import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { addTransfer, fridayOf } from "@/lib/staff/work/closing-server";
import { checkStall, jsonError, NO_STALL_ACCESS, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z
  .object({
    from_stall_id: z.string().uuid(),
    to_stall_id: z.string().uuid(),
    product_id: z.string().uuid(),
    qty: z.number().int().min(1).max(500),
  })
  .refine((v) => v.from_stall_id !== v.to_stall_id, { message: "same stall" });

/**
 * "העברתי לדוכן אחר" (plan 5.4, 2026-12-09): the seller who gives the bouquets
 * logs the move, from their own stall only. The ops manager sees it in
 * "שישי בשטח" and can still log one there.
 */
export async function POST(req: Request) {
  const guard = await requireStaff("stall");
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  try {
    const { admin, today, week } = await workContext();
    const stall = await checkStall(admin, guard.session.employee, today, body.data.from_stall_id, week);
    if (!stall) return jsonError(NO_STALL_ACCESS, 403);
    const res = await addTransfer(admin, {
      friday: fridayOf(week),
      from: body.data.from_stall_id,
      to: body.data.to_stall_id,
      productId: body.data.product_id,
      qty: body.data.qty,
      employeeId: guard.session.employee.id,
    });
    if (!res.ok) return jsonError(res.error, res.status);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    console.error("staff/stall/transfer failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}
