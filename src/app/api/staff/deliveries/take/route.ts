import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { deliveriesAccess } from "@/lib/staff/work/deliveries-server";
import { missing061, NEED_061 } from "@/lib/staff/work/m061";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({ ids: z.array(z.string().uuid()).min(1).max(100), undo: z.boolean().optional() });

/** The courier's "לקחתי (N)": these deliveries are now with the courier. */
export async function POST(req: Request) {
  const guard = await requireStaff("deliveries");
  if (!guard.ok) return guard.response;
  const me = guard.session.employee;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  try {
    const { admin, week } = await workContext();
    const access = await deliveriesAccess(admin, me, week.weekStart);
    if (!access.allowed) return jsonError("השבוע לא שובצת כשליח", 403);
    const { error } = await admin
      .from("orders")
      .update(body.data.undo ? { courier_took_at: null, courier_took_by: null } : { courier_took_at: new Date().toISOString(), courier_took_by: me.id })
      .in("id", body.data.ids)
      .eq("status", "approved")
      .eq("delivery_type", "delivery");
    if (error) return missing061(error) ? jsonError(NEED_061, 409) : jsonError("העדכון נכשל. נסו שוב.", 500);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("staff/deliveries/take failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
