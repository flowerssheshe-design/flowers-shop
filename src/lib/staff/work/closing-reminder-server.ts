import "server-only";
import { pushConfigured, sendPushToEmployees } from "@/lib/staff/marketing/push";
import { hasRole, type StaffIdentity } from "@/lib/staff/access";
import { israelDate, israelWeekday } from "@/lib/staff/week";
import { isOpenNow } from "@/lib/stalls/open-now";
import { loadDayPlans } from "./day-plan-server";
import { closingReminderText, minutesToClose, reminderDue } from "./friday";
import type { Admin } from "./server";

const SENT_KEY = "closing_reminder_sent";

/**
 * Friday: a stall that is still open at its closing time gets a notification to
 * its sellers, and once more a quarter of an hour later, then to the ops manager
 * too. It never closes a stall by itself. Called every five minutes on Friday.
 */
export async function runClosingReminders(admin: Admin, now: Date = new Date()): Promise<{ stalls: number }> {
  if (!pushConfigured() || israelWeekday(now) !== 5) return { stalls: 0 };
  const today = israelDate(now);
  const { data, error } = await admin.from("stalls").select("id, name, is_open, opened_at").eq("is_active", true).eq("is_open", true);
  if (error) throw new Error(error.message);
  const open = ((data ?? []) as { id: string; name: string; is_open: boolean; opened_at: string | null }[]).filter((s) => isOpenNow(s, now));
  if (open.length === 0) return { stalls: 0 };

  const [{ plans }, markRes] = await Promise.all([
    loadDayPlans(admin, today),
    admin.from("system_settings").select("value").eq("key", SENT_KEY).maybeSingle(),
  ]);
  if (markRes.error) throw new Error(markRes.error.message);
  const mark = markRes.data?.value as { date?: string; stalls?: Record<string, number> } | null | undefined;
  const sent: Record<string, number> = mark?.date === today ? { ...mark.stalls } : {};

  const due = open.flatMap((s) => {
    const closesAt = plans[String(s.id)]?.closes_at ?? null;
    const stage = reminderDue(minutesToClose(today, closesAt, now), sent[String(s.id)] ?? 0);
    return stage && closesAt ? [{ id: String(s.id), name: s.name, closesAt, stage }] : [];
  });
  if (due.length === 0) return { stalls: 0 };

  // Mark first: a run that fails half way must not send the same thing every five minutes.
  for (const d of due) sent[d.id] = d.stage;
  const { error: markError } = await admin
    .from("system_settings")
    .upsert({ key: SENT_KEY, value: { date: today, stalls: sent }, updated_at: now.toISOString() }, { onConflict: "key" });
  if (markError) throw new Error(markError.message);

  const [shiftsRes, teamRes] = await Promise.all([
    admin.from("shifts").select("employee_id, stall_id").eq("work_date", today).eq("shift_type", "stall"),
    admin.from("employees").select("*").eq("is_active", true),
  ]);
  const shifts = (shiftsRes.data ?? []) as { employee_id: string; stall_id: string | null }[];
  const managers = ((teamRes.data ?? []) as (StaffIdentity & { id: string })[]).filter((e) => hasRole(e, "ops_manager")).map((e) => String(e.id));
  for (const d of due) {
    const sellers = shifts.filter((s) => String(s.stall_id) === d.id).map((s) => String(s.employee_id));
    const text = closingReminderText(d.name, d.closesAt, d.stage);
    // Useless later in the day, so a phone that was off doesn't get it hours after.
    const send = (ids: string[], url: string) => (ids.length ? sendPushToEmployees(admin, ids, { ...text, url }, 60 * 30) : null);
    await send(Array.from(new Set(sellers)), "/staff/stall");
    if (d.stage === 2 || sellers.length === 0) await send(managers.filter((id) => !sellers.includes(id)), "/staff/stalls");
  }
  return { stalls: due.length };
}
