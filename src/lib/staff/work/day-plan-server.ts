import "server-only";
import type { Admin } from "./server";
import { closingTime } from "./friday";
import { missing064 } from "./m064";

export type StallDayPlan = {
  /** The change put in the till (null: nobody wrote it). */
  cash_float: number | null;
  /** "HH:MM": the end of the last seller's shift there, as the owner scheduled it. */
  closes_at: string | null;
};

/** Each stall's float and closing time on this Friday. Before migration 064: only the shifts' end times. */
export async function loadDayPlans(admin: Admin, friday: string): Promise<{ ready: boolean; plans: Record<string, StallDayPlan> }> {
  const [planRes, shiftsRes] = await Promise.all([
    admin.from("stall_day_plan").select("stall_id, cash_float").eq("work_date", friday),
    admin.from("shifts").select("stall_id, end_time").eq("work_date", friday).eq("shift_type", "stall"),
  ]);
  if (planRes.error && !missing064(planRes.error)) console.error("stall_day_plan:", planRes.error.message);
  const ends: Record<string, string[]> = {};
  for (const s of (shiftsRes.data ?? []) as { stall_id: string | null; end_time: string }[]) {
    if (s.stall_id) (ends[String(s.stall_id)] ??= []).push(s.end_time);
  }
  const set = new Map(((planRes.error ? [] : planRes.data ?? []) as { stall_id: string; cash_float: number | null }[]).map((r) => [String(r.stall_id), r]));
  const plans: Record<string, StallDayPlan> = {};
  for (const id of new Set([...Object.keys(ends), ...Array.from(set.keys())])) {
    const row = set.get(id);
    plans[id] = {
      cash_float: row?.cash_float === null || row?.cash_float === undefined ? null : Number(row.cash_float),
      closes_at: closingTime(ends[id] ?? []),
    };
  }
  return { ready: !planRes.error, plans };
}

export async function saveDayPlan(
  admin: Admin,
  row: { friday: string; stallId: string; employeeId: string; cash_float: number | null },
): Promise<{ ok: true } | { ok: false; needs064: boolean; message: string }> {
  const patch: Record<string, unknown> = {
    work_date: row.friday,
    stall_id: row.stallId,
    updated_by: row.employeeId,
    updated_at: new Date().toISOString(),
    cash_float: row.cash_float,
  };
  const { error } = await admin.from("stall_day_plan").upsert(patch, { onConflict: "work_date,stall_id" });
  if (error) return { ok: false, needs064: missing064(error), message: error.message };
  return { ok: true };
}
