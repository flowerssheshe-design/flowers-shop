import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { israelWeekday } from "@/lib/staff/week";
import { fridayOf, markDelivered, undoDrop } from "@/lib/staff/work/closing-server";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// Pages still open from before may send the list of bouquets too: it is ignored.
const Body = z.object({ stall_id: z.string().uuid() });

/**
 * The driver was at the stall: one tap, nothing to count (Friday only). The
 * stall's list is what the split gives it; no stock moves, and a second tap
 * changes nothing.
 */
export async function POST(req: Request) {
  const guard = await requireStaff(["supply", "stalls"]);
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;

  try {
    const { admin, week, now } = await workContext();
    if (israelWeekday(now) !== 5) return jsonError("מסמנים דוכן ביום שישי, כשמגיעים אליו.", 409);
    const { data: stall } = await admin.from("stalls").select("id").eq("id", body.data.stall_id).eq("is_active", true).maybeSingle();
    if (!stall) return jsonError("הדוכן לא נמצא", 404);
    const res = await markDelivered(admin, {
      stallId: body.data.stall_id,
      friday: fridayOf(week),
      employeeId: guard.session.employee.id,
    });
    if (!res.saved) return jsonError("לדוכן הזה עוד לא חולקו זרים. דברו עם מנהל התפעול.", 409);
    return NextResponse.json({ ok: true, ...res });
  } catch (e) {
    console.error("staff/supply/drop failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}

const UndoBody = z.object({ stall_id: z.string().uuid() });

/** "ביטול": the driver marked the stall by mistake. */
export async function DELETE(req: Request) {
  const guard = await requireStaff(["supply", "stalls"]);
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, UndoBody);
  if (!body.ok) return body.response;
  try {
    const { admin, week, now } = await workContext();
    if (israelWeekday(now) !== 5) return jsonError("אפשר לבטל רק ביום שישי.", 409);
    await undoDrop(admin, { stallId: body.data.stall_id, friday: fridayOf(week), employeeId: guard.session.employee.id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("staff/supply/drop undo failed:", e);
    return jsonError("הביטול נכשל. נסו שוב.", 500);
  }
}
