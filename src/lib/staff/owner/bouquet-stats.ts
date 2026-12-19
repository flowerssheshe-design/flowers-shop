// The owner's "זרים › סטטיסטיקה" (owner, 2026-12-20): every bouquet over a
// period, like the "דוכנים" page: how many sold, the money, the profit, how
// much of what came from the supplier was sold, and where it sells best.
// Pure: the API loads the rows, this works it out.

import { isCounted, num, orderChannel, orderItems, type OrderRow, type ProductRow, type StallRow, type SupplierLineRow } from "./week-math";

export type BouquetStatsWeek = {
  weekStart: string;
  friday: string;
  /** The week's orders window (from the previous close to this close), ISO. */
  from: string;
  to: string;
};

export type BouquetStatsInput = {
  weeks: BouquetStatsWeek[];
  orders: OrderRow[];
  products: ProductRow[];
  stalls: StallRow[];
  supplierLines: (SupplierLineRow & { week_start: string })[];
};

export type BouquetStat = {
  product_id: string;
  title: string;
  qty: number;
  revenue: number;
  /** What the sold bouquets cost (product cost price). */
  cost: number;
  profit: number;
  /** Sold at a stall / ordered on the website (any other channel counts as website). */
  stalls: number;
  website: number;
  /** What came from the supplier in the period (received, or as ordered); null when nothing was ordered. */
  came: number | null;
  /** Sold out of what came, 0–100; null without a supplier order. */
  soldPct: number | null;
  /** Average sold per Friday of the period. */
  perFriday: number | null;
  topStall: { name: string; qty: number } | null;
  /** Sold at each stall, most first (opens from "דוכן מוביל"). */
  byStall: { name: string; qty: number }[];
  /** Sold per Friday, oldest first. */
  trend: number[];
};

export type BouquetStats = {
  /** The period asked for, set by the API; the page fades while it differs from the picked one. */
  asked?: number;
  weeks: number;
  /** The Fridays of the period, oldest first (the trend's dates). */
  fridays: string[];
  totals: { qty: number; revenue: number; profit: number; soldPct: number | null };
  bouquets: BouquetStat[];
};

export const BOUQUET_SORTS = [
  { key: "qty", label: "כמות" },
  { key: "revenue", label: "כסף" },
  { key: "profit", label: "רווח" },
  { key: "soldPct", label: "% נמכר" },
] as const;
export type BouquetSort = (typeof BOUQUET_SORTS)[number]["key"];

export function sortBouquets(list: BouquetStat[], by: BouquetSort): BouquetStat[] {
  return [...list].sort((a, b) => (Number(b[by] ?? -1) || 0) - (Number(a[by] ?? -1) || 0) || b.qty - a.qty);
}

export function buildBouquetStats(input: BouquetStatsInput): BouquetStats {
  const ordered = [...input.weeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const index = new Map(ordered.map((w, i) => [w.weekStart, i]));
  const windows = ordered.map((w) => ({ start: w.weekStart, from: new Date(w.from).getTime(), to: new Date(w.to).getTime() }));
  const weekOf = (iso: string) => {
    const t = new Date(iso).getTime();
    return windows.find((w) => t >= w.from && t < w.to)?.start ?? null;
  };
  const productBy = new Map(input.products.map((p) => [p.id, p]));
  const stallName = new Map(input.stalls.map((s) => [s.id, s.name]));

  type Acc = { title: string; qty: number; revenue: number; cost: number; stalls: number; website: number; byStall: Map<string, number>; trend: number[] };
  const acc = new Map<string, Acc>();
  const get = (id: string, title: string) => {
    let a = acc.get(id);
    if (!a) acc.set(id, (a = { title: productBy.get(id)?.title ?? title, qty: 0, revenue: 0, cost: 0, stalls: 0, website: 0, byStall: new Map(), trend: ordered.map(() => 0) }));
    return a;
  };

  for (const o of input.orders) {
    if (!isCounted(o)) continue;
    const week = weekOf(o.created_at);
    if (week === null) continue;
    const i = index.get(week) ?? 0;
    const atStall = orderChannel(o) === "stall";
    for (const it of orderItems(o)) {
      const a = get(it.productId, it.title);
      a.qty += it.qty;
      a.revenue += it.qty * it.price;
      a.cost += it.qty * num(productBy.get(it.productId)?.cost_price);
      a.trend[i] += it.qty;
      if (atStall) {
        a.stalls += it.qty;
        if (o.stall_id) a.byStall.set(o.stall_id, (a.byStall.get(o.stall_id) ?? 0) + it.qty);
      } else a.website += it.qty;
    }
  }

  const cameBy = new Map<string, number>();
  for (const l of input.supplierLines) {
    if (!index.has(String(l.week_start).slice(0, 10))) continue;
    const came = l.received_qty ?? l.final_qty;
    cameBy.set(l.product_id, (cameBy.get(l.product_id) ?? 0) + (Number(came) || 0));
  }

  const weeks = ordered.length;
  const bouquets: BouquetStat[] = Array.from(acc.entries())
    .filter(([, a]) => a.qty > 0)
    .map(([id, a]) => {
      const came = cameBy.get(id) ?? 0;
      const stalls = Array.from(a.byStall.entries())
        .sort((x, y) => y[1] - x[1])
        .map(([sid, n]) => ({ name: stallName.get(sid) ?? "דוכן", qty: n }));
      const top = stalls[0];
      return {
        product_id: id,
        title: a.title,
        qty: a.qty,
        revenue: Math.round(a.revenue),
        cost: Math.round(a.cost),
        profit: Math.round(a.revenue - a.cost),
        stalls: a.stalls,
        website: a.website,
        came: came > 0 ? came : null,
        soldPct: came > 0 ? Math.min(100, Math.round((a.qty / came) * 100)) : null,
        perFriday: weeks > 0 ? Math.round((a.qty / weeks) * 10) / 10 : null,
        topStall: top ?? null,
        byStall: stalls,
        trend: a.trend,
      };
    })
    .sort((x, y) => y.qty - x.qty);

  const totalQty = bouquets.reduce((n, b) => n + b.qty, 0);
  const withCame = bouquets.filter((b) => b.came !== null);
  const cameAll = withCame.reduce((n, b) => n + (b.came ?? 0), 0);
  return {
    weeks,
    fridays: ordered.map((w) => w.friday),
    totals: {
      qty: totalQty,
      revenue: bouquets.reduce((n, b) => n + b.revenue, 0),
      profit: bouquets.reduce((n, b) => n + b.profit, 0),
      soldPct: cameAll > 0 ? Math.min(100, Math.round((withCame.reduce((n, b) => n + b.qty, 0) / cameAll) * 100)) : null,
    },
    bouquets,
  };
}
