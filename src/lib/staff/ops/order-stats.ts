import { phoneKey } from "@/lib/customer-phone";
import { normalizeItems } from "./orders";

// "סטטיסטיקה" on the manager's orders page: where orders came from, what was
// ordered most, who ordered most. Cancelled orders and stall sales don't count.

export type StatRow = {
  status?: unknown;
  total_amount?: unknown;
  items?: unknown;
  customer_name?: unknown;
  customer_phone?: unknown;
  payment_method?: unknown;
  delivery_type?: unknown;
  fulfillment_type?: unknown;
  tracking_link_id?: unknown;
};

export type OrderStats = {
  orders: number;
  revenue: number;
  sources: { label: string; orders: number }[];
  bouquets: { title: string; qty: number }[];
  customers: { name: string; phone: string; orders: number; total: number }[];
  delivery: number;
  pickup: number;
  pay: { bit: number; paybox: number; cash: number };
};

export const DIRECT = "הקישור הרגיל";

export function orderStats(rows: StatRow[], source: (linkId: unknown) => string | null, top = 5): OrderStats {
  const live = rows.filter((r) => r.status !== "cancelled");
  const sources = new Map<string, number>();
  const bouquets = new Map<string, number>();
  const customers = new Map<string, { name: string; phone: string; orders: number; total: number }>();
  const pay = { bit: 0, paybox: 0, cash: 0 };
  let revenue = 0;
  let delivery = 0;
  for (const r of live) {
    const total = Number(r.total_amount) || 0;
    revenue += total;
    const s = source(r.tracking_link_id) ?? DIRECT;
    sources.set(s, (sources.get(s) ?? 0) + 1);
    for (const i of normalizeItems(r.items)) bouquets.set(i.title, (bouquets.get(i.title) ?? 0) + i.qty);
    const phone = phoneKey(String(r.customer_phone ?? ""));
    const key = phone || String(r.customer_name ?? "");
    if (key) {
      const c = customers.get(key) ?? { name: String(r.customer_name ?? ""), phone: String(r.customer_phone ?? ""), orders: 0, total: 0 };
      c.orders += 1;
      c.total += total;
      customers.set(key, c);
    }
    if ((r.fulfillment_type ?? r.delivery_type) === "delivery") delivery += 1;
    if (r.payment_method === "bit" || r.payment_method === "paybox" || r.payment_method === "cash") pay[r.payment_method] += 1;
  }
  return {
    orders: live.length,
    revenue: Math.round(revenue),
    sources: Array.from(sources, ([label, orders]) => ({ label, orders })).sort((a, b) => b.orders - a.orders),
    bouquets: Array.from(bouquets, ([title, qty]) => ({ title, qty }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, top),
    customers: Array.from(customers.values())
      .sort((a, b) => b.orders - a.orders || b.total - a.total)
      .slice(0, top)
      .map((c) => ({ ...c, total: Math.round(c.total) })),
    delivery,
    pickup: live.length - delivery,
    pay,
  };
}
