// The owner's "דוכנים" page (docs/stock-plan.md §5.8): every stall over a
// period, so the owner can see which stall does best and sort by what
// matters to them. Pure: the API loads the rows, this works it out.

import { isCounted, num, orderChannel, orderItems, round2, type OrderRow, type PayrollLine, type ProductRow, type ShiftRow, type StallRow } from "./week-math";
import { shiftHours } from "@/lib/staff/payroll";
import { israelDate } from "@/lib/staff/week";
import { israelTime } from "./week-summary";

export type StallStatsWeek = {
  weekStart: string;
  friday: string;
  /** The week's pay per employee (after exclusions). */
  payrollLines: PayrollLine[];
  /** The week's shifts (any day), to split each seller's pay between the stalls by hours. */
  shifts: ShiftRow[];
  /** What each stall had that Friday, per bouquet (dropped + transfers in − out), when it was closed. */
  had: Record<string, number>;
};

export type StallStatsInput = {
  weeks: StallStatsWeek[];
  /** Orders of the whole period; only the stall sales are used. */
  orders: OrderRow[];
  products: ProductRow[];
  stalls: StallRow[];
};

export type StallStat = {
  stall_id: string;
  name: string;
  /** Fridays the stall sold anything. */
  fridays: number;
  revenue: number;
  bouquets: number;
  /** What the sold bouquets cost (product cost price). */
  cost: number;
  /** The sellers' pay, split by their hours at this stall. */
  pay: number;
  profit: number;
  hours: number;
  perHour: number | null;
  /** Average per Friday it worked. */
  perFriday: number | null;
  /** Sold out of what the stall had, 0–100; null when no closing was saved. */
  soldPct: number | null;
  /** Fridays this stall sold the most of all stalls. */
  wins: number;
  topBouquet: { title: string; qty: number } | null;
  /** Every bouquet the stall sold, most sold first (the table under "הזר המוביל"). */
  bouquetList: { title: string; qty: number; revenue: number }[];
  /** "11:00", the hour with the most bouquets sold over the period. */
  peakHour: string | null;
  /** Revenue per Friday, oldest first (0 when it did not work). */
  trend: number[];
};

export type StallStats = {
  /** The period asked for (weeks back), set by the API; the page fades while it differs from the picked one. */
  asked?: number;
  weeks: number;
  fridays: string[];
  totals: { revenue: number; bouquets: number; profit: number };
  stalls: StallStat[];
};

type Acc = {
  revenue: number;
  bouquets: number;
  cost: number;
  pay: number;
  hours: number;
  sold: number;
  had: number;
  fridays: Set<string>;
  byBouquet: Map<string, { title: string; qty: number; revenue: number }>;
  byHour: Map<string, number>;
  byWeek: Map<string, number>;
};

const emptyAcc = (): Acc => ({
  revenue: 0,
  bouquets: 0,
  cost: 0,
  pay: 0,
  hours: 0,
  sold: 0,
  had: 0,
  fridays: new Set(),
  byBouquet: new Map(),
  byHour: new Map(),
  byWeek: new Map(),
});

export function buildStallStats(input: StallStatsInput): StallStats {
  const costById = new Map(input.products.map((p) => [p.id, num(p.cost_price)]));
  const names = new Map(input.stalls.map((s) => [s.id, s.name]));
  const acc = new Map<string, Acc>();
  const get = (id: string) => {
    let a = acc.get(id);
    if (!a) acc.set(id, (a = emptyAcc()));
    return a;
  };
  const weekOf = (iso: string) => {
    // The week a sale belongs to: the latest week that started on or before its Israel date.
    let best: StallStatsWeek | null = null;
    const day = israelDate(new Date(iso));
    for (const w of input.weeks) if (w.weekStart <= day && (!best || w.weekStart > best.weekStart)) best = w;
    return best;
  };

  for (const o of input.orders) {
    if (!o.stall_id || orderChannel(o) !== "stall" || !isCounted(o)) continue;
    const w = weekOf(o.created_at);
    if (!w) continue;
    const a = get(o.stall_id);
    const amount = num(o.total_amount);
    a.revenue += amount;
    a.byWeek.set(w.weekStart, (a.byWeek.get(w.weekStart) ?? 0) + amount);
    a.fridays.add(w.friday);
    const hour = `${israelTime(o.created_at).slice(0, 2)}:00`;
    for (const it of orderItems(o)) {
      a.bouquets += it.qty;
      a.sold += it.qty;
      a.cost += it.qty * (costById.get(it.productId) ?? 0);
      const b = a.byBouquet.get(it.productId) ?? { title: it.title, qty: 0, revenue: 0 };
      b.qty += it.qty;
      b.revenue += it.qty * it.price;
      a.byBouquet.set(it.productId, b);
      a.byHour.set(hour, (a.byHour.get(hour) ?? 0) + it.qty);
    }
  }

  // Pay and hours: each employee's week pay goes to the stalls in proportion to their hours there.
  const soldPctWeeks = new Map<string, { sold: number; had: number }>();
  for (const w of input.weeks) {
    const hoursBy = new Map<string, number>();
    const stallHoursBy = new Map<string, Map<string, number>>();
    for (const sh of w.shifts) {
      const h = shiftHours(sh);
      if (h <= 0) continue;
      hoursBy.set(sh.employee_id, (hoursBy.get(sh.employee_id) ?? 0) + h);
      if (!sh.stall_id) continue;
      const m = stallHoursBy.get(sh.employee_id) ?? new Map<string, number>();
      m.set(sh.stall_id, (m.get(sh.stall_id) ?? 0) + h);
      stallHoursBy.set(sh.employee_id, m);
      get(sh.stall_id).hours += h;
    }
    for (const line of w.payrollLines) {
      const m = stallHoursBy.get(line.employee_id);
      const total = hoursBy.get(line.employee_id) ?? 0;
      if (!m || total <= 0) continue;
      for (const [stallId, h] of Array.from(m.entries())) get(stallId).pay += line.amount * (h / total);
    }
    // Sold out of what the stall had, only for stalls with a closing that Friday.
    for (const [stallId, had] of Object.entries(w.had)) {
      if (had <= 0) continue;
      const soldThisWeek = weekBouquets(input.orders, stallId, w, weekOf);
      const s = soldPctWeeks.get(stallId) ?? { sold: 0, had: 0 };
      s.sold += soldThisWeek;
      s.had += had;
      soldPctWeeks.set(stallId, s);
    }
  }

  // Who sold the most each Friday.
  const wins = new Map<string, number>();
  for (const w of input.weeks) {
    let lead: { id: string; rev: number } | null = null;
    for (const [id, a] of Array.from(acc.entries())) {
      const rev = a.byWeek.get(w.weekStart) ?? 0;
      if (rev > 0 && (!lead || rev > lead.rev)) lead = { id, rev };
    }
    if (lead) wins.set(lead.id, (wins.get(lead.id) ?? 0) + 1);
  }

  const ordered = [...input.weeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const stalls: StallStat[] = Array.from(acc.entries())
    .filter(([, a]) => a.revenue > 0 || a.bouquets > 0)
    .map(([id, a]) => {
      let top: { title: string; qty: number } | null = null;
      for (const b of Array.from(a.byBouquet.values())) if (!top || b.qty > top.qty) top = b;
      let peak: string | null = null;
      for (const [h, q] of Array.from(a.byHour.entries())) if (!peak || q > (a.byHour.get(peak) ?? 0)) peak = h;
      const pct = soldPctWeeks.get(id);
      const profit = a.revenue - a.cost - a.pay;
      return {
        stall_id: id,
        name: names.get(id) ?? "דוכן",
        fridays: a.fridays.size,
        revenue: round2(a.revenue),
        bouquets: a.bouquets,
        cost: round2(a.cost),
        pay: round2(a.pay),
        profit: round2(profit),
        hours: round2(a.hours),
        perHour: a.hours > 0 ? round2(a.revenue / a.hours) : null,
        perFriday: a.fridays.size > 0 ? round2(a.revenue / a.fridays.size) : null,
        soldPct: pct && pct.had > 0 ? Math.min(100, Math.round((pct.sold / pct.had) * 100)) : null,
        wins: wins.get(id) ?? 0,
        topBouquet: top ? { title: top.title, qty: top.qty } : null,
        bouquetList: Array.from(a.byBouquet.values())
          .sort((x, y) => y.qty - x.qty || y.revenue - x.revenue)
          .map((b) => ({ title: b.title, qty: b.qty, revenue: round2(b.revenue) })),
        peakHour: peak,
        trend: ordered.map((w) => round2(a.byWeek.get(w.weekStart) ?? 0)),
      };
    })
    .sort((x, y) => y.revenue - x.revenue);

  return {
    weeks: input.weeks.length,
    fridays: ordered.map((w) => w.friday),
    totals: {
      revenue: round2(stalls.reduce((n, s) => n + s.revenue, 0)),
      bouquets: stalls.reduce((n, s) => n + s.bouquets, 0),
      profit: round2(stalls.reduce((n, s) => n + s.profit, 0)),
    },
    stalls,
  };
}

/** Bouquets that left the stall that week: its own sales, and website orders picked up there (they were dropped there too). */
function weekBouquets(orders: OrderRow[], stallId: string, w: StallStatsWeek, weekOf: (iso: string) => StallStatsWeek | null): number {
  let n = 0;
  for (const o of orders) {
    const sale = o.stall_id === stallId && orderChannel(o) === "stall" && isCounted(o);
    const pickup = o.pickup_stall_id === stallId && orderChannel(o) !== "stall" && o.status !== "cancelled";
    if (!sale && !pickup) continue;
    if (weekOf(o.created_at)?.weekStart !== w.weekStart) continue;
    for (const it of orderItems(o)) n += it.qty;
  }
  return n;
}

/** The ways the owner can sort the stalls. */
export const STALL_SORTS = {
  revenue: "כסף",
  profit: "רווח",
  soldPct: "% נמכר",
  wins: "ניצחונות",
} as const;
export type StallSort = keyof typeof STALL_SORTS;

export function sortStalls(stalls: StallStat[], by: StallSort): StallStat[] {
  const val = (s: StallStat) => (s[by] ?? -1) as number;
  return [...stalls].sort((a, b) => val(b) - val(a));
}
