import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/staff/guard";
import { missing061, NEED_061 } from "@/lib/staff/work/m061";
import { jsonError, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

async function mark(id: string, took: boolean, by: string | null) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError("ההזמנה לא נמצאה", 404);
  try {
    const { admin } = await workContext();
    const { data, error } = await admin
      .from("orders")
      .update(took ? { courier_took_at: new Date().toISOString(), courier_took_by: by } : { courier_took_at: null, courier_took_by: null })
      .eq("id", id)
      .eq("status", "approved")
      .eq("delivery_type", "delivery")
      .select("id");
    if (error) return missing061(error) ? jsonError(NEED_061, 409) : jsonError("העדכון נכשל. נסו שוב.", 500);
    if (!data || data.length === 0) return jsonError("המשלוח כבר נמסר או שאינו מאושר", 409);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("staff/stall/handoff failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}

/** "נמסר לשליח": the delivery's bouquets left the stall with the courier. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff("stall");
  if (!guard.ok) return guard.response;
  return mark((await ctx.params).id, true, null);
}

/** Undo "נמסר לשליח". */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff("stall");
  if (!guard.ok) return guard.response;
  return mark((await ctx.params).id, false, null);
}
