// Friday at the stalls, without counting at the end of the day (docs/stock-plan.md):
// the driver presses "הורדתי" at each stall, sellers sell without limits, and
// the ops manager closes Friday on a pre-filled page. What is left is worked
// out: dropped + in − out − sold − customer orders − donated = gap.
// Pure rules, shared by the API, the screens and the tests.

/** A stall gap from this many bouquets (either way) needs a short explanation. */
export const GAP_NEEDS_NOTE = 3;

/** Qty per product: Record<productId, qty>. */
export type Qty = Record<string, number>;

const n = (v: unknown) => Math.max(0, Math.trunc(Number(v) || 0));

/**
 * The stall stock change when the driver drops `dropped` where the stall had
 * `base` on its list (the split, or what an earlier "הורדתי" said).
 */
export function dropDeltas(base: Qty, dropped: Qty): { product_id: string; delta: number }[] {
  const ids = new Set([...Object.keys(base), ...Object.keys(dropped)]);
  const out: { product_id: string; delta: number }[] = [];
  for (const id of Array.from(ids)) {
    const delta = n(dropped[id]) - n(base[id]);
    if (delta !== 0) out.push({ product_id: id, delta });
  }
  return out;
}

export type ClosingLine = {
  product_id: string;
  title: string;
  dropped: number;
  transfers_in: number;
  transfers_out: number;
  sold: number;
  /** Website orders taken from this stall (pickup or delivery). */
  orders: number;
  donated: number;
  /** dropped + in − out − sold − orders − donated. Negative = sold more than the list (usually a transfer not logged). */
  gap: number;
};

/** What should be left of a bouquet at the end of the day (never below zero). */
export function expectedLeft(l: Omit<ClosingLine, "donated" | "gap">): number {
  return Math.max(0, l.dropped + l.transfers_in - l.transfers_out - l.sold - l.orders);
}

export function lineGap(l: Omit<ClosingLine, "gap">): number {
  return l.dropped + l.transfers_in - l.transfers_out - l.sold - l.orders - l.donated;
}

/**
 * The pre-filled closing of one stall: one line per bouquet that moved there
 * today. "Donated" starts as what is left (what was not sold is given away),
 * unless the ops manager already saved a number.
 */
export function closingLines(input: {
  products: { id: string; title: string }[];
  dropped: Qty;
  transfersIn: Qty;
  transfersOut: Qty;
  sold: Qty;
  orders: Qty;
  savedDonated?: Qty | null;
}): ClosingLine[] {
  const out: ClosingLine[] = [];
  for (const p of input.products) {
    const base = {
      product_id: p.id,
      title: p.title,
      dropped: n(input.dropped[p.id]),
      transfers_in: n(input.transfersIn[p.id]),
      transfers_out: n(input.transfersOut[p.id]),
      sold: n(input.sold[p.id]),
      orders: n(input.orders[p.id]),
    };
    if (base.dropped + base.transfers_in + base.transfers_out + base.sold + base.orders === 0) continue;
    const saved = input.savedDonated?.[p.id];
    const donated = saved === undefined || saved === null ? expectedLeft(base) : n(saved);
    out.push({ ...base, donated, gap: lineGap({ ...base, donated }) });
  }
  return out;
}

export function closingTotals(lines: ClosingLine[]) {
  const t = { dropped: 0, sold: 0, orders: 0, donated: 0, gap: 0, missing: 0, extra: 0 };
  for (const l of lines) {
    t.dropped += l.dropped;
    t.sold += l.sold;
    t.orders += l.orders;
    t.donated += l.donated;
    t.gap += l.gap;
    if (l.gap > 0) t.missing += l.gap;
    else t.extra -= l.gap;
  }
  return t;
}

/** Does this stall's gap need an explanation? Counted in bouquets either way. */
export function gapNeedsNote(lines: ClosingLine[]): boolean {
  const t = closingTotals(lines);
  return t.missing >= GAP_NEEDS_NOTE || t.extra >= GAP_NEEDS_NOTE;
}

/**
 * Cash the stall should hand in: cash stall sales, plus cash paid on pickup
 * for website orders handed over at the stall (deliveries are the courier's).
 */
export function expectedCash(
  orders: { status?: string | null; total_amount: number | string | null; payment_method?: string | null; order_type?: string | null; fulfillment_type?: string | null }[],
): number {
  let sum = 0;
  for (const o of orders) {
    if (o.payment_method !== "cash") continue;
    if (o.order_type === "stall") {
      if (o.status !== "completed") continue;
    } else {
      if (o.status !== "completed" || o.fulfillment_type === "delivery") continue;
    }
    sum += Number(o.total_amount) || 0;
  }
  return Math.round(sum * 100) / 100;
}

/** Adds an order's items to a per-product count. */
export function addItems(into: Qty, items: unknown): Qty {
  if (!Array.isArray(items)) return into;
  for (const it of items as { productId?: string; product_id?: string; id?: string; qty?: number; quantity?: number }[]) {
    const id = it?.productId ?? it?.product_id ?? it?.id;
    const qty = n(it?.qty ?? it?.quantity);
    if (!id || qty <= 0) continue;
    into[id] = (into[id] ?? 0) + qty;
  }
  return into;
}

/**
 * Friday is closed for all stalls together (owner, 2026-12-09): the manager
 * sees and fixes one total, and it is saved per stall. Each stall keeps its
 * own number, and only the change is spread: more goes to the stall with the
 * biggest weight (the most dropped there), less is taken from the stalls that
 * have the most, never below 0. Works for counts and for shekels.
 */
export function spreadTotal(own: Record<string, number>, total: number, weight: Record<string, number> = own): Record<string, number> {
  const out: Record<string, number> = { ...own };
  const ids = Object.keys(out);
  if (ids.length === 0) return out;
  const round = (n: number) => Math.round(n * 100) / 100;
  let diff = round(total - ids.reduce((a, id) => a + out[id], 0));
  if (diff > 0) {
    const to = [...ids].sort((a, b) => (weight[b] ?? 0) - (weight[a] ?? 0) || out[b] - out[a])[0];
    out[to] = round(out[to] + diff);
    return out;
  }
  for (const id of [...ids].sort((a, b) => out[b] - out[a])) {
    if (diff >= 0) break;
    const take = Math.min(out[id], -diff);
    out[id] = round(out[id] - take);
    diff = round(diff + take);
  }
  return out;
}
