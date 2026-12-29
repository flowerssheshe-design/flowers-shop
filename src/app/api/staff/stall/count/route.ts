import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { missing061 } from "@/lib/staff/work/m061";
import { checkStall, jsonError, NO_STALL_ACCESS, parseBody, workContext } from "@/lib/staff/work/server";
import { israelTimeToDate, israelWeekday } from "@/lib/staff/week";
import { fridayOf, markDelivered } from "@/lib/staff/work/closing-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  stall_id: z.string().uuid(),
  kind: z.enum(["open", "close"]),
  /** Close: how many are left. Open: not asked (pages open from before may still send it; ignored). */
  counts: z.record(z.string().uuid(), z.number().int().min(0).max(1000)).default({}),
  /** Open: the change in the till. Close: the cash in the till. */
  cash_counted: z.number().min(0).max(1_000_000).nullable().optional(),
  /** "HH:MM" the seller says the stall opened / closed (defaults to now; the seller can change it). */
  at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});

/**
 * The seller's day: "פתחתי דוכן" (the change in the till, then sales open;
 * nobody confirms what arrived, owner 2026-12-28) and "סגרתי דוכן" (what is left and the cash in
 * the till). The time is the one the seller confirmed (now, or typed); it is
 * kept in created_at, so no new column is needed. Opens or closes
 * the stall on the website too. Before migration 061 only the open / closed
 * state is saved (saved: false).
 */
export async function POST(req: Request) {
  const guard = await requireStaff("stall");
  if (!guard.ok) return guard.response;
  const me = guard.session.employee;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;
  try {
    const { admin, today, week } = await workContext();
    const stall = await checkStall(admin, me, today, v.stall_id, week);
    if (!stall) return jsonError(NO_STALL_ACCESS, 403);

    const at = v.at
      ? israelTimeToDate(today, Number(v.at.slice(0, 2)) * 60 + Number(v.at.slice(3, 5))).toISOString()
      : new Date().toISOString();
    const { error } = await admin.from("stall_counts").upsert(
      {
        work_date: today,
        stall_id: v.stall_id,
        kind: v.kind,
        counts: v.kind === "open" ? {} : v.counts,
        cash_counted: v.cash_counted ?? null,
        employee_id: me.id,
        created_at: at,
      },
      { onConflict: "work_date,stall_id,kind" },
    );
    if (error && !missing061(error)) {
      console.error("staff/stall/count:", error);
      return jsonError("השמירה נכשלה. נסו שוב.", 500);
    }

    const open = v.kind === "open";
    // A stall that opened surely got its bouquets, also when the driver forgot to
    // mark it: its list is written now. No stock moves.
    if (open && israelWeekday(new Date()) === 5) {
      try {
        await markDelivered(admin, { stallId: v.stall_id, friday: fridayOf(week), employeeId: me.id });
      } catch (e) {
        console.error("staff/stall/count delivered:", e);
      }
    }
    const update = (withStamp: boolean) =>
      admin
        .from("stalls")
        .update(withStamp ? { is_open: true, opened_at: at } : { is_open: open })
        .eq("id", v.stall_id);
    let res = await update(open);
    if (res.error && /opened_at/.test(res.error.message)) res = await update(false);
    if (res.error) return jsonError("העדכון נכשל. נסו שוב.", 500);
    return NextResponse.json({ ok: true, saved: !error });
  } catch (e) {
    console.error("staff/stall/count failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
