import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { addTransfer, fridayOf } from "@/lib/staff/work/closing-server";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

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

/** "רישום העברה": bouquets moved between stalls on Friday. */
export async function POST(req: Request) {
  const guard = await requireStaff("closing");
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  try {
    const { admin, week } = await workContext();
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
    console.error("staff/closing/transfer failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}
