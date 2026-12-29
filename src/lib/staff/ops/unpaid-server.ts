import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { israelDate, israelWeekday } from "@/lib/staff/week";
import { pushConfigured, sendPushToEmployees } from "@/lib/staff/marketing/push";
import { orderApproverIds } from "@/lib/staff/work/new-order-push";
import { isLateUnpaid, unpaidReminderDue, unpaidReminderText, type UnpaidRow } from "./unpaid";

const SENT_KEY = "unpaid_reminder_sent";

function israelHour(at: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", hour: "numeric", hourCycle: "h23" }).format(at)) || 0;
}

/** Once a day: tells the people who approve orders how many orders wait for a payment check (called every hour). */
export async function runUnpaidReminder(
  admin: ReturnType<typeof createAdminClient>,
  now: Date = new Date(),
): Promise<{ waiting: number; sent: number }> {
  const none = { waiting: 0, sent: 0 };
  if (!pushConfigured()) return none;
  const today = israelDate(now);
  const { data: mark } = await admin.from("system_settings").select("value").eq("key", SENT_KEY).maybeSingle();
  const last = typeof mark?.value === "string" ? mark.value : null;
  if (!unpaidReminderDue({ weekday: israelWeekday(now), hour: israelHour(now), date: today }, last)) return none;

  // Orders can be for up to 3 Fridays ahead. "*": for_friday exists only after migration 058.
  const since = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin.from("orders").select("*").eq("status", "pending_payment").gte("created_at", since).limit(1000);
  if (error) throw new Error(error.message);
  const waiting = ((data ?? []) as UnpaidRow[]).filter((o) => isLateUnpaid(o, now)).length;
  if (waiting === 0) return none;

  // Mark first, so two runs at the same time can't both send.
  const { error: markError } = await admin
    .from("system_settings")
    .upsert({ key: SENT_KEY, value: today, updated_at: now.toISOString() }, { onConflict: "key" });
  if (markError) throw new Error(markError.message);
  const sent = await sendPushToEmployees(admin, await orderApproverIds(admin), { ...unpaidReminderText(waiting), url: "/staff/orders" }, 60 * 60 * 6);
  return { waiting, sent };
}
