// Pure supplier-order math: how many of each bouquet to order this week,
// and the stock that is left for live sale after the pre-orders.

import { isCounted, orderChannel, orderItems, type OrderRow, type ProductRow, type SupplierLineRow } from "./week-math";

/**
 * How the quantity to order is set for a bouquet:
 * - "extra": pre-orders + a fixed extra.
 * - "total": a fixed total that covers pre-orders and live sale; if more were
 *   pre-ordered than that, order what was pre-ordered.
 */
export type OrderMode = "extra" | "total";

export function asOrderMode(v: unknown): OrderMode {
  return v === "total" ? "total" : "extra";
}

/** What to order from the supplier for one bouquet. */
export function finalQtyFor(mode: OrderMode, amount: number, preorderQty: number): number {
  const a = Math.max(0, Math.floor(Number(amount) || 0));
  const pre = Math.max(0, Math.floor(Number(preorderQty) || 0));
  return mode === "total" ? Math.max(a, pre) : pre + a;
}

/** A fix after the send: a total, or the bouquet's rule again (number + "כולל הזמנות"). */
export type SupplierFix = { product_id: string; final_qty?: number; mode?: OrderMode; extra_qty?: number };

/** The new total of a fix. The rule counts the pre-orders as they were at the send. */
export function fixedFinalQty(f: SupplierFix, preorderAtSend: number): number {
  if (f.mode !== undefined && f.extra_qty !== undefined) return finalQtyFor(f.mode, f.extra_qty, preorderAtSend);
  return Math.max(0, Math.floor(Number(f.final_qty) || 0));
}

export type SupplierLine = {
  product_id: string;
  title: string;
  /** Pre-ordered this week (from orders, always fresh). */
  preorder_qty: number;
  mode: OrderMode;
  /** The number for the mode: the extra ("extra") or the total ("total"). */
  extra_qty: number;
  /** What is actually ordered from the supplier (always finalQtyFor). */
  final_qty: number;
  /** final − pre-ordered: the stock for live sale. */
  live_qty: number;
  /** True when this line was saved before (not just the defaults). */
  saved: boolean;
  /** "צפי לדוכנים": how many the stalls are expected to sell (null = no history yet). */
  forecast: number | null;
};

/** Weeks closed on the new Friday-closing page before the stall forecast trusts stall sales. */
export const CLEAN_WEEKS_NEEDED = 2;

/**
 * "צפי לדוכנים" per bouquet (docs/stock-plan.md 5.2): the average stall sales
 * of the last weeks. Stall sales before the new system aren't reliable, so
 * until enough weeks were closed on the new closing page the forecast comes
 * from earlier supplier orders instead: what was ordered beyond the pre-orders.
 */
export function stallForecast(input: {
  /** Past weeks closed on the new closing page, with stall units sold per product. */
  cleanWeeks: Map<string, number>[];
  /** Earlier weeks' supplier lines (week_start, product, final, pre-ordered). */
  pastLines: { week_start: string; product_id: string; final_qty: number; preorder_qty: number }[];
}): Map<string, number> {
  const out = new Map<string, number>();
  if (input.cleanWeeks.length >= CLEAN_WEEKS_NEEDED) {
    const ids = new Set(input.cleanWeeks.flatMap((w) => Array.from(w.keys())));
    for (const id of Array.from(ids)) {
      const sum = input.cleanWeeks.reduce((t, w) => t + (w.get(id) ?? 0), 0);
      out.set(id, Math.round(sum / input.cleanWeeks.length));
    }
    return out;
  }
  const weeks = new Set(input.pastLines.map((l) => l.week_start));
  if (weeks.size === 0) return out;
  const sums = new Map<string, number>();
  for (const l of input.pastLines) {
    const beyond = Math.max(0, Math.floor(Number(l.final_qty) || 0) - Math.floor(Number(l.preorder_qty) || 0));
    sums.set(l.product_id, (sums.get(l.product_id) ?? 0) + beyond);
  }
  for (const [id, sum] of Array.from(sums.entries())) out.set(id, Math.round(sum / weeks.size));
  return out;
}

/**
 * Units per product the website's customers ordered this week (cancelled
 * excluded): pre-orders, and also live orders. A live order made before the
 * supplier order was sent (the site was switched to live by hand, or the
 * order was un-sent and sent again) needs a bouquet from this order too, and
 * at the send the website's stock must not offer it again.
 */
export function preorderQuantities(orders: OrderRow[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const o of orders) {
    const ch = orderChannel(o);
    if (!isCounted(o) || o.status === "archived" || (ch !== "preorder" && ch !== "live")) continue;
    for (const it of orderItems(o)) map.set(it.productId, (map.get(it.productId) ?? 0) + it.qty);
  }
  return map;
}

export function liveStockFor(finalQty: number, preorderQty: number): number {
  return Math.max(0, Math.floor(finalQty) - Math.floor(preorderQty));
}

/**
 * Lines for the supplier screen.
 * - New line: the bouquet's default mode and number (products.order_mode /
 *   default_order_qty).
 * - Saved line: the week's mode and number; "to order" is always worked out
 *   from them and the current pre-orders (finalQtyFor).
 * - Once the order was sent (`frozen`) the saved numbers are shown as they are.
 * Inactive products appear only if they were pre-ordered or saved.
 */
export function computeSupplierLines(
  products: ProductRow[],
  preorders: Map<string, number>,
  saved: SupplierLineRow[],
  frozen = false,
  /** "צפי לדוכנים": a new line suggests pre-orders + this (instead of the bouquet's default). */
  forecast?: Map<string, number>,
): SupplierLine[] {
  const savedById = new Map(saved.map((l) => [l.product_id, l]));
  const lines: SupplierLine[] = [];
  const sorted = [...products].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.title.localeCompare(b.title, "he"),
  );
  for (const p of sorted) {
    const pre = preorders.get(p.id) ?? 0;
    const s = savedById.get(p.id);
    if (p.is_active === false && !pre && !s) continue;

    let preorder_qty = pre;
    let mode: OrderMode;
    let extra_qty: number;
    let final_qty: number;
    if (s && frozen) {
      preorder_qty = s.preorder_qty;
      mode = asOrderMode(s.order_mode);
      extra_qty = s.extra_qty;
      final_qty = s.final_qty;
    } else if (s) {
      mode = asOrderMode(s.order_mode);
      extra_qty = Math.max(0, s.extra_qty);
      final_qty = finalQtyFor(mode, extra_qty, pre);
    } else if (forecast?.has(p.id)) {
      // The system suggests: website orders + what the stalls are expected to sell.
      mode = "extra";
      extra_qty = Math.max(0, forecast.get(p.id) ?? 0);
      final_qty = finalQtyFor(mode, extra_qty, pre);
    } else {
      mode = asOrderMode(p.order_mode);
      extra_qty = Math.max(0, Math.floor(Number(p.default_order_qty) || 0));
      final_qty = finalQtyFor(mode, extra_qty, pre);
    }
    lines.push({
      product_id: p.id,
      title: p.title,
      preorder_qty,
      mode,
      extra_qty,
      final_qty,
      live_qty: liveStockFor(final_qty, preorder_qty),
      saved: Boolean(s),
      forecast: forecast?.has(p.id) ? forecast.get(p.id)! : null,
    });
  }
  return lines;
}

/** WhatsApp text for the supplier, in the spirit of lib/supplier-message.ts. */
export function buildSupplierWhatsApp(
  lines: Pick<SupplierLine, "title" | "final_qty">[],
  weekStart: string,
  weekEnd: string,
): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-");
    return `${d}.${m}.${y}`;
  };
  const ordered = lines.filter((l) => l.final_qty > 0);
  const total = ordered.reduce((s, l) => s + l.final_qty, 0);
  const out: string[] = [];
  out.push("שלום, הזמנה שבועית מ״לתת מהלב״ 🌷");
  out.push(`שבוע ${fmt(weekStart)}–${fmt(weekEnd)}`);
  out.push("");
  if (ordered.length === 0) {
    out.push("השבוע אין הזמנה.");
  } else {
    for (const l of ordered) out.push(`• ${l.title} – ${l.final_qty}`);
    out.push("");
    out.push(`סה״כ: ${total} יחידות`);
  }
  out.push("");
  out.push("תודה רבה!");
  return out.join("\n");
}

/** Where the week's supplier list stands: being prepared, waiting for the owner, or approved. */
export type SupplierStage = "draft" | "proposed" | "approved";

export function supplierStage(proposedAt: string | null | undefined, orderedAt: string | null | undefined): SupplierStage {
  if (orderedAt) return "approved";
  return proposedAt ? "proposed" : "draft";
}

/**
 * The owner fixes what was really ordered after the approval. The website
 * stock moves by the difference — unless the driver already wrote what
 * arrived, which is what the stock follows from then on.
 */
export function orderFixStockDelta(line: { final_qty: number; received_qty?: number | null }, newFinal: number): number {
  if (line.received_qty !== null && line.received_qty !== undefined) return 0;
  return Math.max(0, Math.floor(newFinal)) - Math.max(0, Math.floor(Number(line.final_qty) || 0));
}
