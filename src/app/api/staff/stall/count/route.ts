import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { missing061 } from "@/lib/staff/work/m061";
import { checkStall, jsonError, NO_STALL_ACCESS, parseBody, workContext } from "@/lib/staff/work/server";
import { israelTimeToDate, israelWeekday } from "@/lib/staff/week";
import { fridayOf, loadDrops, saveDrop } from "@/lib/staff/work/closing-server";
import { sameDrop } from "@/lib/staff/work/arrivals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  stall_id: z.string().uuid(),
  kind: z.enum(["open", "close"]),
  counts: z.record(z.string().uuid(), z.number().int().min(0).max(1000)),
  /** Open: the change in the till. Close: the cash in the till. */
  cash_counted: z.number().min(0).max(1_000_000).nullable().optional(),
  /** "HH:MM" the seller says the stall opened / closed (defaults to now; the seller can change it). */
  at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});

/**
 * The seller's count: "פתחתי דוכן" (what arrived at the stall, the change in
 * the till, then sales open) and "סגרתי דוכן" (what is left and the cash in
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
        counts: v.counts,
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
    // A stall that opened surely got its bouquets: "פתחתי דוכן" is also the
    // driver's "הורדתי" here, with the seller's corrections (Friday only).
    let dropSaved = false;
    if (open && israelWeekday(new Date()) === 5) {
      try {
        const drops = await loadDrops(admin, fridayOf(week));
        if (!sameDrop(drops[v.stall_id]?.qty ?? null, v.counts)) {
          await saveDrop(admin, { stallId: v.stall_id, friday: fridayOf(week), employeeId: me.id, items: v.counts });
          dropSaved = true;
        }
      } catch (e) {
        console.error("staff/stall/count drop:", e);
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
    return NextResponse.json({ ok: true, saved: !error, dropSaved });
  } catch (e) {
    console.error("staff/stall/count failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
