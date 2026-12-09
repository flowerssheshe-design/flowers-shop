import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { missing061 } from "@/lib/staff/work/m061";
import { checkStall, jsonError, NO_STALL_ACCESS, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  stall_id: z.string().uuid(),
  kind: z.enum(["open", "close"]),
  counts: z.record(z.string().uuid(), z.number().int().min(0).max(1000)),
  cash_counted: z.number().min(0).max(1_000_000).nullable().optional(),
});

/**
 * The seller's count: "פותחים" (what arrived at the stall, then sales open)
 * and "סגור דוכן" (what is left and the cash in the till). Opens or closes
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

    const { error } = await admin.from("stall_counts").upsert(
      {
        work_date: today,
        stall_id: v.stall_id,
        kind: v.kind,
        counts: v.counts,
        cash_counted: v.kind === "close" ? v.cash_counted ?? null : null,
        employee_id: me.id,
        created_at: new Date().toISOString(),
      },
      { onConflict: "work_date,stall_id,kind" },
    );
    if (error && !missing061(error)) {
      console.error("staff/stall/count:", error);
      return jsonError("השמירה נכשלה. נסו שוב.", 500);
    }

    const open = v.kind === "open";
    const update = (withStamp: boolean) =>
      admin
        .from("stalls")
        .update(withStamp ? { is_open: true, opened_at: new Date().toISOString() } : { is_open: open })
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
