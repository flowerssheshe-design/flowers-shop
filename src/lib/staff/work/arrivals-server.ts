import "server-only";
import { cutStallsForShortage, undoStallMoves } from "@/lib/staff/ops/stall-split-server";
import type { Admin } from "./server";

// How many of a bouquet came from the supplier, and the stock that follows it.
// The website stock counts on what was ordered: it moves by the difference.

export type SupplierLine = {
  final_qty?: number;
  received_qty?: number | null;
  free_qty?: number | null;
  [k: string]: unknown;
};
export type StallMove = { stall_id: string; product_id: string; delta: number };

export const NEED_ORDER_SENT = "אפשר לעדכן כמה הגיע רק אחרי שההזמנה מהספק סומנה כנשלחה.";

export async function loadLine(admin: Admin, weekStart: string, productId: string): Promise<SupplierLine | null> {
  const { data, error } = await admin.from("supplier_order_lines").select("*").eq("week_start", weekStart).eq("product_id", productId).maybeSingle();
  if (error) throw new Error(`supplier line: ${error.message}`);
  return (data as SupplierLine | null) ?? null;
}

export async function orderSent(admin: Admin, weekStart: string): Promise<boolean> {
  const { data } = await admin.from("business_weeks").select("supplier_ordered_at").eq("week_start", weekStart).maybeSingle();
  return Boolean((data as { supplier_ordered_at?: string | null } | null)?.supplier_ordered_at);
}

/** What the stock counts on: what came, or what was ordered while nothing was written. */
export function countedOn(line: SupplierLine | null): number {
  return Number(line?.received_qty ?? line?.final_qty ?? 0) || 0;
}

export type MoveResult =
  | { ok: true; before: number; delta: number; moves: StallMove[]; line: SupplierLine | null }
  /** Customers' orders hold the bouquets: at most `free` can come off. */
  | { ok: false; reason: "held"; before: number; free: number }
  | { ok: false; reason: "failed"; message: string };

/**
 * Writes how many came and moves the stock by the difference, once. The line is
 * taken first (only if nobody changed it since it was read), so a second tap at
 * the same moment finds nothing left to do. After the split was locked a
 * shortage comes off what no stall holds, then off the stalls that have the
 * most, never off customers' orders. If the stock can't move, the line goes back.
 */
export async function moveReceived(
  admin: Admin,
  weekStart: string,
  productId: string,
  target: number,
  /** Other fields of the line saved in the same step (free_qty, unit_cost, picked_up). */
  extra: Record<string, unknown> = {},
): Promise<MoveResult> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const line = await loadLine(admin, weekStart, productId);
    const before = countedOn(line);
    const at = new Date().toISOString();
    let saved: SupplierLine | null;
    if (line) {
      const q = admin
        .from("supplier_order_lines")
        .update({ ...extra, received_qty: target, updated_at: at })
        .eq("week_start", weekStart)
        .eq("product_id", productId);
      const had = line.received_qty;
      const res = await (had === null || had === undefined ? q.is("received_qty", null) : q.eq("received_qty", had)).select("*");
      if (res.error) return { ok: false, reason: "failed", message: res.error.message };
      if (!res.data?.length) continue; // someone else wrote it meanwhile: read again
      saved = res.data[0] as SupplierLine;
    } else {
      const res = await admin
        .from("supplier_order_lines")
        .insert({ week_start: weekStart, product_id: productId, preorder_qty: 0, extra_qty: 0, final_qty: 0, ...extra, received_qty: target, updated_at: at })
        .select("*");
      if (res.error) {
        if (res.error.code === "23505") continue; // the line was just added
        return { ok: false, reason: "failed", message: res.error.message };
      }
      saved = (res.data?.[0] as SupplierLine | undefined) ?? null;
    }

    const putBack = async () => {
      if (line) {
        const old: Record<string, unknown> = { received_qty: line.received_qty ?? null };
        for (const k of Object.keys(extra)) if (line[k] !== undefined) old[k] = line[k];
        await admin.from("supplier_order_lines").update(old).eq("week_start", weekStart).eq("product_id", productId).eq("received_qty", target);
      } else {
        await admin.from("supplier_order_lines").delete().eq("week_start", weekStart).eq("product_id", productId).eq("received_qty", target);
      }
    };

    const delta = target - before;
    if (delta > 0) {
      const { error } = await admin.rpc("increment_inventory", { p_product_id: productId, p_qty: delta });
      if (error) {
        await putBack();
        return { ok: false, reason: "failed", message: error.message };
      }
      return { ok: true, before, delta, moves: [], line: saved };
    }
    if (delta === 0) return { ok: true, before, delta, moves: [], line: saved };

    const held = async (): Promise<MoveResult> => {
      await putBack();
      const { data } = await admin.from("inventory").select("live_stock_count").eq("product_id", productId).maybeSingle();
      return { ok: false, reason: "held", before, free: Number(data?.live_stock_count) || 0 };
    };
    const cut = await cutStallsForShortage(admin, productId, -delta);
    if (!cut.ok) return held();
    const { data: after, error } = await admin.rpc("decrement_inventory", { p_product_id: productId, p_qty: -delta });
    if (error || after === null || after === undefined) {
      await undoStallMoves(admin, cut.moves);
      return held();
    }
    return { ok: true, before, delta, moves: cut.moves, line: saved };
  }
  return { ok: false, reason: "failed", message: "busy" };
}
