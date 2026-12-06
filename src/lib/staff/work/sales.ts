// Pure helpers for stall sales: building the order items, totals and the
// daily cash / Bit split. No server imports, so the UI can use them too.

export type StallPaymentMethod = "cash" | "bit" | "paybox";

export type SaleLineInput = {
  product_id: string;
  qty: number;
  unit_price: number;
};

export type SaleProduct = {
  id: string;
  title: string;
  image_url?: string | null;
};

export type StallOrderItem = {
  productId: string;
  title: string;
  qty: number;
  price: number;
  image_url: string | null;
  /** Units that came off the stall's stock (less than qty = sold beyond the list). Missing on old sales = qty. */
  from_stall?: number;
  /** Units that came off the general stock. Missing on old sales = qty. */
  from_general?: number;
};

/** Rounds money to agorot so floating point never leaks into totals. */
export function roundMoney(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function lineTotal(line: { qty: number; unit_price: number }): number {
  return roundMoney(line.qty * line.unit_price);
}

export function computeSaleTotal(lines: { qty: number; unit_price: number }[]): number {
  return roundMoney(lines.reduce((sum, l) => sum + l.qty * l.unit_price, 0));
}

/**
 * Merges lines of the same product priced the same, and builds the order
 * items with the actual price. Returns null when a product is unknown.
 */
export function buildStallOrderItems(
  lines: SaleLineInput[],
  products: Map<string, SaleProduct>,
): StallOrderItem[] | null {
  const merged = new Map<string, StallOrderItem>();
  for (const line of lines) {
    const product = products.get(line.product_id);
    if (!product) return null;
    const price = roundMoney(line.unit_price);
    const key = `${line.product_id}|${price}`;
    const existing = merged.get(key);
    if (existing) existing.qty += line.qty;
    else
      merged.set(key, {
        productId: product.id,
        title: product.title,
        qty: line.qty,
        price,
        image_url: product.image_url ?? null,
      });
  }
  return Array.from(merged.values());
}

/** Quantity per product, for the stock changes of a sale (or its undo). */
export function qtyByProduct(items: { productId: string; qty: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const it of items) {
    const qty = Math.trunc(Number(it.qty) || 0);
    if (!it.productId || qty <= 0) continue;
    out.set(it.productId, (out.get(it.productId) ?? 0) + qty);
  }
  return out;
}

export type SalesSummary = {
  count: number;
  total: number;
  bit: number;
  cash: number;
  paybox: number;
  /** Anything that is neither cash nor Bit (should not happen for stall sales). */
  other: number;
  units: number;
};

export function summarizeSales(
  orders: {
    status?: string | null;
    total_amount: number | string | null;
    payment_method?: string | null;
    items?: { qty: number }[] | null;
  }[],
): SalesSummary {
  const out: SalesSummary = { count: 0, total: 0, bit: 0, cash: 0, paybox: 0, other: 0, units: 0 };
  for (const o of orders) {
    if (o.status === "cancelled" || o.status === "archived") continue;
    const amount = Number(o.total_amount) || 0;
    out.count += 1;
    out.total += amount;
    if (o.payment_method === "bit") out.bit += amount;
    else if (o.payment_method === "cash") out.cash += amount;
    else if (o.payment_method === "paybox") out.paybox += amount;
    else out.other += amount;
    for (const it of o.items ?? []) out.units += Math.trunc(Number(it.qty) || 0);
  }
  out.total = roundMoney(out.total);
  out.bit = roundMoney(out.bit);
  out.cash = roundMoney(out.cash);
  out.paybox = roundMoney(out.paybox);
  out.other = roundMoney(out.other);
  return out;
}

/**
 * Splits the units taken off a stock count over the sale's items (in order),
 * so each item knows how much really came off. Whatever is left over was sold
 * beyond the list (the stall never blocks a sale).
 */
export function allocateTaken(
  items: StallOrderItem[],
  takenByProduct: Map<string, number>,
  field: "from_stall" | "from_general",
): StallOrderItem[] {
  const left = new Map(takenByProduct);
  return items.map((it) => {
    const available = Math.max(0, left.get(it.productId) ?? 0);
    const take = Math.min(it.qty, available);
    left.set(it.productId, available - take);
    return { ...it, [field]: take };
  });
}

/** Units sold beyond what the stall had on its list. */
export function overListUnits(items: StallOrderItem[]): number {
  return items.reduce((sum, it) => sum + Math.max(0, it.qty - (it.from_stall ?? it.qty)), 0);
}

/** Quantity per product to give back on undo: only what really came off that stock. */
export function returnByProduct(
  items: { productId: string; qty: number; from_stall?: number; from_general?: number }[],
  field: "from_stall" | "from_general",
): Map<string, number> {
  return qtyByProduct(items.map((it) => ({ productId: it.productId, qty: it[field] ?? it.qty })));
}

/** Same seller, same stall, same method and same flowers at the same prices. */
export function saleSignature(
  paymentMethod: string | null | undefined,
  items: { productId: string; qty: number; price: number }[],
): string {
  const parts = items
    .map((it) => `${it.productId}:${Math.trunc(Number(it.qty) || 0)}:${roundMoney(it.price)}`)
    .sort();
  return `${paymentMethod ?? ""}|${parts.join(",")}`;
}

/** Seconds in which an identical sale from the same seller counts as a double tap. */
export const DUPLICATE_SALE_SECONDS = 6;

/** The recent sale that this one repeats (a double tap or a network retry), if any. */
export function findDuplicateSale<O extends { created_at: string; payment_method: string | null; items: { productId: string; qty: number; price: number }[] | null; status?: string | null }>(
  recent: O[],
  paymentMethod: string,
  items: { productId: string; qty: number; price: number }[],
  now: Date,
  seconds: number = DUPLICATE_SALE_SECONDS,
): O | null {
  const sig = saleSignature(paymentMethod, items);
  const since = now.getTime() - seconds * 1000;
  for (const o of recent) {
    if (o.status && o.status !== "completed") continue;
    if (new Date(o.created_at).getTime() < since) continue;
    if (saleSignature(o.payment_method, o.items ?? []) === sig) return o;
  }
  return null;
}
