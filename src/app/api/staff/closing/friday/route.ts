import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { fridayOf } from "@/lib/staff/work/closing-server";
import { saveDayPlan } from "@/lib/staff/work/day-plan-server";
import { addArrival, closeDay, countArrival, fixMissing, loadDesk, markStep } from "@/lib/staff/work/friday-server";
import { NEED_064 } from "@/lib/staff/work/m064";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** The ops manager's Friday, all its steps in one read. */
export async function GET() {
  const guard = await requireStaff("closing");
  if (!guard.ok) return guard.response;
  try {
    const { admin, settings, week, now } = await workContext();
    return NextResponse.json(await loadDesk(admin, settings, week, now));
  } catch (e) {
    console.error("staff/closing/friday GET failed:", e);
    return jsonError("לא הצלחנו לטעון את יום שישי. נסו לרענן.", 500);
  }
}

const id = z.string().uuid();
const count = z.number().int().min(0).max(10_000);
const Body = z.discriminatedUnion("do", [
  /** How many of a bouquet came. */
  z.object({ do: z.literal("count"), product_id: id, qty: count }),
  /** A bouquet that is not in the system came. */
  z.object({ do: z.literal("new"), title: z.string().trim().min(2, "כתבו שם לזר").max(60), price: z.number().positive("כתבו מחיר ללקוח").max(10_000), qty: count.min(1) }),
  /** An order whose bouquet didn't come: the money was returned, or another bouquet instead. */
  z.object({ do: z.literal("fix"), order_id: id, product_id: id, had: count, qty: count, action: z.enum(["refund", "swap"]), to_id: id.optional() }),
  /** A step is done, or opened again. */
  z.object({ do: z.literal("step"), step: z.enum(["arrivals", "split"]), done: z.boolean() }),
  /** The change in a stall's till. When it closes is the owner's, from the shifts. */
  z.object({
    do: z.literal("plan"),
    stall_id: id,
    cash_float: z.number().min(0).max(100_000).nullable(),
  }),
  /** The day's summary is approved. */
  z.object({
    do: z.literal("close"),
    left: z.record(id, count),
    cash: z.number().min(0).max(1_000_000).nullable(),
    to: z.enum(["needy", "workers"]).nullable(),
    note: z.string().trim().max(300),
  }),
]);

/** The ops manager and the owner only. Approving a customer's payment is never done here. */
export async function POST(req: Request) {
  const guard = await requireStaff("closing");
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;
  const me = guard.session.employee.id;
  try {
    const { admin, settings, week, today } = await workContext();
    const friday = fridayOf(week);
    if (v.do === "count") {
      const res = await countArrival(admin, week, v.product_id, v.qty);
      return res.ok ? NextResponse.json(res) : jsonError(res.error, res.status);
    }
    if (v.do === "new") {
      const res = await addArrival(admin, week, { title: v.title, price: v.price, qty: v.qty });
      return res.ok ? NextResponse.json(res) : jsonError(res.error, res.status);
    }
    if (v.do === "fix") {
      const res = await fixMissing(admin, week, {
        orderId: v.order_id,
        productId: v.product_id,
        had: v.had,
        qty: v.qty,
        action: v.action,
        toId: v.to_id,
      });
      return res.ok ? NextResponse.json(res) : jsonError(res.error, res.status);
    }
    if (v.do === "plan") {
      const { data: stall } = await admin.from("stalls").select("id").eq("id", v.stall_id).eq("is_active", true).maybeSingle();
      if (!stall) return jsonError("הדוכן לא נמצא", 404);
      const res = await saveDayPlan(admin, { friday, stallId: v.stall_id, employeeId: me, cash_float: v.cash_float });
      if (!res.ok) {
        if (res.needs064) return jsonError(NEED_064, 409);
        throw new Error(res.message);
      }
      return NextResponse.json({ ok: true });
    }
    if (today < friday) return jsonError("את זה עושים ביום שישי.", 409);
    if (v.do === "step") {
      await markStep(admin, week, v.step, v.done, me);
      return NextResponse.json({ ok: true });
    }
    const res = await closeDay(admin, settings, week, { left: v.left, cash: v.cash, to: v.to, note: v.note, employeeId: me });
    return res.ok ? NextResponse.json({ ok: true }) : jsonError(res.error, res.status);
  } catch (e) {
    console.error("staff/closing/friday POST failed:", v.do, e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}
