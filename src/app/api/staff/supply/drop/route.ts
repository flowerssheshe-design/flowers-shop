import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { israelWeekday } from "@/lib/staff/week";
import { fridayOf, saveDrop, undoDrop } from "@/lib/staff/work/closing-server";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  stall_id: z.string().uuid(),
  items: z
    .array(z.object({ product_id: z.string().uuid(), qty: z.number().int().min(0).max(1000) }))
    .max(200),
});

/**
 * "הורדתי": the driver left these bouquets at the stall (Friday only). This
 * becomes the stall's list; pressing again at the same stall corrects it.
 */
export async function POST(req: Request) {
  const guard = await requireStaff(["supply", "stalls"]);
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;

  try {
    const { admin, week, now } = await workContext();
    if (israelWeekday(now) !== 5) return jsonError("מסמנים \"הורדתי\" ביום שישי, בדוכן עצמו.", 409);
    const { data: stall } = await admin.from("stalls").select("id").eq("id", body.data.stall_id).eq("is_active", true).maybeSingle();
    if (!stall) return jsonError("הדוכן לא נמצא", 404);
    const items: Record<string, number> = {};
    for (const it of body.data.items) items[it.product_id] = (items[it.product_id] ?? 0) + it.qty;
    const res = await saveDrop(admin, {
      stallId: body.data.stall_id,
      friday: fridayOf(week),
      employeeId: guard.session.employee.id,
      items,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (e) {
    console.error("staff/supply/drop failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}

const UndoBody = z.object({ stall_id: z.string().uuid() });

/** "ביטול": the driver pressed "הורדתי" by mistake, or starts over. */
export async function DELETE(req: Request) {
  const guard = await requireStaff(["supply", "stalls"]);
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, UndoBody);
  if (!body.ok) return body.response;
  try {
    const { admin, week, now } = await workContext();
    if (israelWeekday(now) !== 5) return jsonError("מבטלים \"הורדתי\" ביום שישי.", 409);
    await undoDrop(admin, { stallId: body.data.stall_id, friday: fridayOf(week), employeeId: guard.session.employee.id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("staff/supply/drop undo failed:", e);
    return jsonError("הביטול נכשל. נסו שוב.", 500);
  }
}
