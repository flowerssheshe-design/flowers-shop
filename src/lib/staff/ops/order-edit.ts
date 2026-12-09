import type { OrderItem } from "./types";

// Orders the order manager makes or changes by hand (demo board "אחראי הזמנות").

/**
 * The order's items after an edit. A bouquet already on the order keeps the
 * price the customer was given (a member discount stays); a new one costs
 * today's price. Quantity 0 removes the line.
 */
export function repriceItems(
  current: OrderItem[],
  wanted: { productId: string; qty: number }[],
  products: { id: string; title: string; price_standard: number }[],
): { items: OrderItem[]; missing: string[] } {
  const had = new Map(current.map((i) => [i.productId, i]));
  const byId = new Map(products.map((p) => [p.id, p]));
  const items: OrderItem[] = [];
  const missing: string[] = [];
  for (const w of wanted) {
    const qty = Math.max(0, Math.trunc(w.qty));
    if (qty === 0) continue;
    const old = had.get(w.productId);
    if (old) {
      items.push({ ...old, qty });
      continue;
    }
    const p = byId.get(w.productId);
    if (!p) {
      missing.push(w.productId);
      continue;
    }
    items.push({ productId: p.id, title: p.title, qty, price: Number(p.price_standard) || 0 });
  }
  return { items, missing };
}

export function itemsTotal(items: OrderItem[], deliveryFee: number): number {
  const sum = items.reduce((a, i) => a + i.price * i.qty, 0) + Math.max(0, deliveryFee);
  return Math.round(sum * 100) / 100;
}

/** Same items and quantities, in any order? */
export function sameItems(a: OrderItem[], b: OrderItem[]): boolean {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((i) => [i.productId, i.qty]));
  return b.every((i) => m.get(i.productId) === i.qty);
}

/** Status of an order made by hand: like the website (cash pickup is approved, the rest wait for payment). */
export function manualStatus(payment: "bit" | "paybox" | "cash", fulfillment: "pickup" | "delivery"): "approved" | "pending_payment" {
  return payment === "cash" && fulfillment === "pickup" ? "approved" : "pending_payment";
}

/** Past customers from their orders: one per phone, the latest name and address, how many orders. */
export function customersFromOrders(
  rows: { customer_name: string | null; customer_phone: string | null; delivery_address?: string | null; user_id?: string | null; created_at: string }[],
  query: string,
  limit = 8,
): { name: string; phone: string; address: string | null; user_id: string | null; orders: number }[] {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const by = new Map<string, { name: string; phone: string; address: string | null; user_id: string | null; orders: number; at: string }>();
  for (const r of rows) {
    const phone = String(r.customer_phone ?? "").trim();
    if (!phone) continue;
    const key = phone.replace(/\D/g, "");
    const cur = by.get(key);
    if (!cur) {
      by.set(key, { name: String(r.customer_name ?? ""), phone, address: r.delivery_address ?? null, user_id: r.user_id ?? null, orders: 1, at: r.created_at });
      continue;
    }
    cur.orders += 1;
    if (r.created_at > cur.at) {
      cur.at = r.created_at;
      cur.name = String(r.customer_name ?? cur.name);
      cur.phone = phone;
      cur.address = r.delivery_address ?? cur.address;
    }
    cur.user_id = cur.user_id ?? r.user_id ?? null;
  }
  return Array.from(by.values())
    .filter((c) => !q || c.name.toLowerCase().includes(q) || (digits.length >= 3 && c.phone.replace(/\D/g, "").includes(digits)))
    .sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name, "he"))
    .slice(0, limit)
    .map(({ at: _at, ...c }) => c);
}

/**
 * Prices for an order taken by hand: the order manager's own price for a
 * bouquet when given, otherwise today's price less the customer's discount
 * (the website's rounding).
 */
export function priceManualItems(
  wanted: { productId: string; qty: number; price?: number | null }[],
  products: { id: string; title: string; price_standard: number }[],
  discountPercent: number,
): { items: OrderItem[]; missing: string[] } {
  const base = repriceItems([], wanted, products);
  const own = new Map(wanted.map((w) => [w.productId, w.price]));
  const pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const items = base.items.map((i) => {
    const set = own.get(i.productId);
    if (set != null && Number.isFinite(set) && set >= 0) return { ...i, price: Math.round(set * 100) / 100 };
    return { ...i, price: pct ? Math.round((i.price * (100 - pct)) / 100) : i.price };
  });
  return { items, missing: base.missing };
}
