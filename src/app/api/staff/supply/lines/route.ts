import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { hasRole } from "@/lib/staff/access";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";
import { applyStallMoves, loadStallSplit } from "@/lib/staff/ops/stall-split-server";
import { checkFreeQty } from "@/lib/staff/ops/stall-split";
import { moveReceived, NEED_ORDER_SENT, orderSent } from "@/lib/staff/work/arrivals-server";
import { fridayOf, withDropSync } from "@/lib/staff/work/closing-server";
import { canDecideDistribution } from "@/lib/staff/work/distribution";
import { noteCount } from "@/lib/staff/work/friday-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z
  .object({
    product_id: z.string().uuid(),
    picked_up: z.boolean().optional(),
    /** How many really came from the supplier (free ones included). Changes the stock by the difference. */
    received_qty: z.number().int().min(0).max(10_000).optional(),
    /** More came than before, after the split was locked: the stall the extra ones go to. */
    surplus_to: z.string().uuid().optional(),
    /** How many of what came were free (not paid to the supplier). */
    free_qty: z.number().int().min(0).max(10_000).optional(),
    /** What was really paid per bouquet this week (replaces the cost price in the profit). */
    unit_cost: z.number().min(0).max(100_000).nullable().optional(),
  })
  .refine(
    (v) => v.picked_up !== undefined || v.received_qty !== undefined || v.free_qty !== undefined || v.unit_cost !== undefined,
    { message: "nothing to change" },
  );

/**
 * Updates a line of this week's supplier order: picked up (the supply runner),
 * how many really arrived and how many of them were free, and the price paid
 * per bouquet (the managers). The stock moves by the difference. A bouquet
 * that wasn't in the order gets a new line.
 *
 * After the stall split was locked only this bouquet changes: more = it waits
 * outside the stalls for the managers to give it out; fewer = it comes off
 * what no stall holds, then off the stalls that have the most.
 */
export async function PATCH(req: Request) {
  // The supply runner, and the managers (who write what arrived, from stall management).
  const guard = await requireStaff(["supply", "stalls"]);
  if (!guard.ok) return guard.response;

  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;
  // Supplier prices are the owner's only.
  if (v.unit_cost !== undefined && !hasRole(guard.session.employee, "owner")) {
    return jsonError("רק המנהל הראשי רושם מחירי ספק.", 403);
  }
  // What came is counted by the ops manager, not by the driver (owner, 2026-12-28).
  if ((v.received_qty !== undefined || v.free_qty !== undefined || v.surplus_to) && !canDecideDistribution(guard.session.employee)) {
    return jsonError("מנהל התפעול סופר מה הגיע.", 403);
  }

  try {
    const { admin, week } = await workContext();
    const lineRes = await admin.from("supplier_order_lines").select("*").eq("week_start", week.weekStart).eq("product_id", v.product_id).maybeSingle();
    if (lineRes.error) return jsonError("לא הצלחנו לטעון את ההזמנה מהספק", 500);
    const line = lineRes.data as { final_qty?: number; received_qty?: number | null; free_qty?: number | null } | null;

    if (!line && v.received_qty === undefined && v.unit_cost === undefined && v.free_qty === undefined) {
      return jsonError("הזר לא נמצא בהזמנה מהספק של השבוע", 404);
    }

    const before = Number(line?.received_qty ?? line?.final_qty ?? 0);
    const received = v.received_qty ?? before;
    const free = v.free_qty ?? Number(line?.free_qty ?? 0);
    const freeErr = checkFreeQty(received, free);
    if (freeErr) return jsonError(freeErr, 400);

    const patch: Record<string, unknown> = {};
    if (v.picked_up !== undefined) patch.picked_up = v.picked_up;
    if (v.free_qty !== undefined) patch.free_qty = v.free_qty;
    if (v.unit_cost !== undefined) patch.unit_cost = v.unit_cost === null ? null : Math.round(v.unit_cost * 100) / 100;
    const failed = (msg: string) => {
      if (/free_qty/.test(msg)) return jsonError("צריך להריץ את מיגרציה 050 כדי לרשום זרים בחינם.", 409);
      const missing = /received_qty|unit_cost/.test(msg);
      return jsonError(
        missing ? "צריך להריץ את מיגרציה 046 כדי לעדכן כמה הגיע וכמה שולם." : "השמירה נכשלה. נסו שוב.",
        missing ? 409 : 500,
      );
    };

    // Stock: the website stock was set from the ordered amount; move it by what really came.
    let stockDelta = 0;
    let stallMoves: { stall_id: string; product_id: string; delta: number }[] = [];
    let savedLine: unknown;
    if (v.received_qty !== undefined) {
      if (!(await orderSent(admin, week.weekStart))) return jsonError(NEED_ORDER_SENT, 409);
      const target = v.received_qty;
      const res = await withDropSync(admin, fridayOf(week), [v.product_id], () => moveReceived(admin, week.weekStart, v.product_id, target, patch));
      if (!res.ok) {
        if (res.reason === "failed") return failed(res.message);
        return jsonError(
          `יש הזמנות של לקוחות שמחכות לזר הזה: אפשר להוריד מהמלאי עד ${res.free}, כלומר לרשום לפחות ${res.before - res.free}. ` +
            "קודם החליפו לזר אחר או בטלו את ההזמנות ברשימה שמתחת, ואז שמרו שוב.",
          409,
        );
      }
      stockDelta = res.delta;
      stallMoves = res.moves;
      savedLine = res.line;
      // The Friday page shows the same number.
      await noteCount(admin, week, v.product_id, target).catch((e) => console.error("staff/supply/lines count:", e));
    } else {
      patch.updated_at = new Date().toISOString();
      const res = line
        ? await admin.from("supplier_order_lines").update(patch).eq("week_start", week.weekStart).eq("product_id", v.product_id).select("*")
        : await admin
            .from("supplier_order_lines")
            .insert({ week_start: week.weekStart, product_id: v.product_id, preorder_qty: 0, extra_qty: 0, final_qty: 0, ...patch })
            .select("*");
      if (res.error || !res.data?.length) return failed(res.error?.message ?? "");
      savedLine = res.data[0];
    }

    // More than counted after the lock: to the stall that was chosen,
    // otherwise they wait outside the stalls for a manager to give them out.
    let toSplit = 0;
    let surplusTo: string | null = null;
    if (stockDelta > 0) {
      const split = await loadStallSplit(admin).catch(() => null);
      if (split?.lockedAt) {
        toSplit = stockDelta;
        if (v.surplus_to) {
          const moved = await applyStallMoves(admin, [{ stall_id: v.surplus_to, product_id: v.product_id, delta: stockDelta }]);
          if (moved.ok) {
            toSplit = 0;
            surplusTo = v.surplus_to;
          }
        }
      }
    }
    const cutFromStalls = stallMoves.reduce((s, m) => s - m.delta, 0);
    return NextResponse.json({ line: savedLine, stockDelta, toSplit, cutFromStalls, surplusTo });
  } catch (e) {
    console.error("staff/supply/lines failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
