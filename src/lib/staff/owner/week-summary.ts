// The owner's weekly summary (docs/stock-plan.md §5.7): opens with the news,
// hides the boring parts. Pure: the API loads the rows, this works it out.
//
//   1. "השבוע בקצרה": 1–4 cards the system picks by what really stands out.
//   2. Big numbers: sales, net profit, stall gap, with a trend arrow against
//      the average of the weeks before.
//   3. Folded sections, each only when it has something this week.

import type { WeekFinance, OrderRow, ProductRow, ShiftRow, StallRow, SupplierLineRow } from "./week-math";
import { isCounted, orderChannel, orderItems } from "./week-math";
import { GAP_NEEDS_NOTE, type ClosingLine } from "@/lib/staff/work/closing";

export type SummaryClosing = {
  stall_id: string;
  lines: ClosingLine[];
  gap_note?: string | null;
  /** Counted minus what the sales say; null when nothing was counted. */
  cashGap?: number | null;
};

export type SummaryStallSale = {
  created_at: string;
  stall_id: string | null;
  items: unknown;
  total_amount: number | string | null;
  status: string;
  sold_by?: string | null;
};

export type SummaryInput = {
  weekStart: string;
  friday: string;
  /** This week's money (after manual corrections). */
  finance: WeekFinance;
  /** The weeks before, newest first (up to 4). */
  previous: WeekFinance[];
  /** This week's orders (website and stall). */
  orders: OrderRow[];
  /** Website orders of the weeks before, newest week first (up to 4). */
  historyWeeks: OrderRow[][];
  /** This week's stall sales, with the seller. */
  stallSales: SummaryStallSale[];
  products: ProductRow[];
  stalls: StallRow[];
  /** Friday's shifts. */
  shifts: ShiftRow[];
  closings: SummaryClosing[];
  supplierLines: SupplierLineRow[];
  /** Orders already in for a later Friday. */
  ahead: { for_friday: string; items: unknown; status: string }[];
  /** employee id → name. */
  names: Map<string, string>;
};

export type Trend = { dir: "up" | "down" | "flat"; pct: number | null };

export type NewsCard = { key: string; tone: "good" | "bad" | "info"; title: string; text: string };

export type BouquetRow = {
  product_id: string;
  title: string;
  website: number;
  stall: number;
  revenue: number;
  cost: number;
  profit: number;
  /** "10:40 · מרכז": the first stall where it ran out, or null. */
  soldOutAt: string | null;
};

export type StallRowSummary = {
  stall_id: string;
  name: string;
  revenue: number;
  bouquets: number;
  hours: number;
  perHour: number | null;
  /** "11:00", the hour with the most bouquets sold. */
  peakHour: string | null;
  gap: number;
  gapNote: string | null;
  /** Counted cash minus what the sales say (0 = right, or not counted). */
  cashGap: number;
};

export type WeekSummary = {
  weekStart: string;
  friday: string;
  news: NewsCard[];
  big: {
    sales: number;
    salesTrend: Trend;
    net: number;
    netTrend: Trend;
    /** Bouquets missing at the stalls (gap > 0 summed). */
    gap: number;
  };
  bouquets: BouquetRow[] | null;
  stalls: StallRowSummary[] | null;
  discounts: { amount: number; donated: number } | null;
  customers: { returning: number; fresh: number; gone: { name: string; phone: string }[] } | null;
  supplier: { title: string; ordered: number; arrived: number }[] | null;
  ahead: { friday: string; orders: number; bouquets: number }[] | null;
  sellers: { name: string; sales: number; revenue: number }[] | null;
};

const shekels = (n: number) => `₪${n.toLocaleString("he-IL")}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Israel "HH:MM" of a timestamp. */
export function israelTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** "0501234567" from any way of writing an Israeli phone. */
export function phoneKey(phone: string | null | undefined): string {
  const d = String(phone ?? "").replace(/\D/g, "");
  return d.startsWith("972") ? `0${d.slice(3)}` : d;
}

export function trend(now: number, before: number[]): Trend {
  const usable = before.filter((v) => Number.isFinite(v));
  if (usable.length === 0) return { dir: "flat", pct: null };
  const avg = usable.reduce((s, v) => s + v, 0) / usable.length;
  if (avg === 0) return { dir: now > 0 ? "up" : "flat", pct: null };
  const pct = Math.round(((now - avg) / Math.abs(avg)) * 100);
  return { dir: pct >= 5 ? "up" : pct <= -5 ? "down" : "flat", pct };
}

/** Website orders out of all orders (website + stall sales); null when there were none. */
export function websiteShare(f: WeekFinance): number | null {
  const all = f.websiteOrdersCount + f.stallSalesCount;
  return all > 0 ? f.websiteOrdersCount / all : null;
}

/** Share of website orders that moves this many points from the average is news. */
export const SHARE_NEWS_POINTS = 10;
/** A bouquet that runs out before this hour is news. */
export const EARLY_SELLOUT = "12:00";
/** A customer who ordered in this many of the last 4 weeks is a regular. */
export const REGULAR_WEEKS = 3;

function soldOutTimes(input: SummaryInput, stallNames: Map<string, string>): Map<string, { time: string; stall: string }> {
  // Per stall and bouquet: the time of the last sale, when nothing was left at the end.
  const last = new Map<string, string>();
  for (const s of input.stallSales) {
    if (s.status === "cancelled" || !s.stall_id) continue;
    for (const it of orderItems(s as unknown as OrderRow)) {
      const k = `${s.stall_id}:${it.productId}`;
      if (!last.has(k) || last.get(k)! < s.created_at) last.set(k, s.created_at);
    }
  }
  const out = new Map<string, { time: string; stall: string }>();
  for (const c of input.closings) {
    for (const l of c.lines) {
      const had = l.dropped + l.transfers_in - l.transfers_out;
      if (had <= 0 || l.sold + l.orders < had) continue;
      const at = last.get(`${c.stall_id}:${l.product_id}`);
      if (!at) continue;
      const time = israelTime(at);
      const prev = out.get(l.product_id);
      if (!prev || time < prev.time) out.set(l.product_id, { time, stall: stallNames.get(c.stall_id) ?? "" });
    }
  }
  return out;
}

function shiftHours(s: ShiftRow): number {
  const m = (t: string) => {
    const [h, mm] = t.split(":").map(Number);
    return (h || 0) * 60 + (mm || 0);
  };
  const d = m(s.end_time) - m(s.start_time);
  return d > 0 ? d / 60 : 0;
}

/** The website customers of a week, by phone (cancelled orders and stall sales left out). */
function webPhones(orders: OrderRow[]): Map<string, string> {
  return new Map(
    orders
      .filter((o) => isCounted(o) && orderChannel(o) !== "stall" && phoneKey(o.customer_phone))
      .map((o) => [phoneKey(o.customer_phone), String(o.customer_name ?? "")]),
  );
}

/**
 * Regular customers who didn't order this week (§5.6, §5.7): they ordered on
 * the website in at least REGULAR_WEEKS of the weeks before (newest first in
 * `history`, the name from the latest one) and have no order this week.
 */
export function missingRegulars(thisWeekOrders: OrderRow[], history: OrderRow[][]): { name: string; phone: string }[] {
  const thisWeek = webPhones(thisWeekOrders);
  const names = new Map<string, string>();
  const weeksSeen = new Map<string, number>();
  for (const w of history) {
    for (const [phone, name] of Array.from(webPhones(w).entries())) {
      weeksSeen.set(phone, (weeksSeen.get(phone) ?? 0) + 1);
      if (!names.has(phone)) names.set(phone, name);
    }
  }
  return Array.from(weeksSeen.entries())
    .filter(([phone, n]) => n >= REGULAR_WEEKS && !thisWeek.has(phone))
    .map(([phone]) => ({ name: names.get(phone) || phone, phone }));
}

export function buildWeekSummary(input: SummaryInput): WeekSummary {
  const stallNames = new Map(input.stalls.map((s) => [s.id, s.name]));
  const productById = new Map(input.products.map((p) => [p.id, p]));
  const counted = input.orders.filter(isCounted);

  // ---- Bouquets ----
  const byProduct = new Map<string, BouquetRow>();
  for (const o of counted) {
    const stall = orderChannel(o) === "stall";
    for (const it of orderItems(o)) {
      if (!it.productId || it.qty <= 0) continue;
      const p = productById.get(it.productId);
      const row =
        byProduct.get(it.productId) ??
        ({ product_id: it.productId, title: p?.title ?? it.title, website: 0, stall: 0, revenue: 0, cost: 0, profit: 0, soldOutAt: null } as BouquetRow);
      if (stall) row.stall += it.qty;
      else row.website += it.qty;
      row.revenue += it.price * it.qty;
      row.cost += num(p?.cost_price) * it.qty;
      byProduct.set(it.productId, row);
    }
  }
  const sellouts = soldOutTimes(input, stallNames);
  const bouquets = Array.from(byProduct.values())
    .map((r) => {
      const s = sellouts.get(r.product_id);
      return {
        ...r,
        revenue: round2(r.revenue),
        cost: round2(r.cost),
        profit: round2(r.revenue - r.cost),
        soldOutAt: s ? `${s.time}${s.stall ? ` · ${s.stall}` : ""}` : null,
      };
    })
    .sort((a, b) => b.profit - a.profit);

  // ---- Stalls ----
  const closingByStall = new Map(input.closings.map((c) => [c.stall_id, c]));
  const stallAgg = new Map<string, { revenue: number; bouquets: number; byHour: Map<string, number> }>();
  for (const s of input.stallSales) {
    if (s.status === "cancelled" || !s.stall_id) continue;
    const a = stallAgg.get(s.stall_id) ?? { revenue: 0, bouquets: 0, byHour: new Map<string, number>() };
    const qty = orderItems(s as unknown as OrderRow).reduce((n, it) => n + it.qty, 0);
    a.revenue += num(s.total_amount);
    a.bouquets += qty;
    const hour = `${israelTime(s.created_at).slice(0, 2)}:00`;
    a.byHour.set(hour, (a.byHour.get(hour) ?? 0) + qty);
    stallAgg.set(s.stall_id, a);
  }
  const hoursByStall = new Map<string, number>();
  for (const sh of input.shifts) {
    if (!sh.stall_id || sh.work_date !== input.friday) continue;
    hoursByStall.set(sh.stall_id, (hoursByStall.get(sh.stall_id) ?? 0) + shiftHours(sh));
  }
  const stallIds = new Set([...Array.from(stallAgg.keys()), ...input.closings.map((c) => c.stall_id)]);
  const stalls: StallRowSummary[] = Array.from(stallIds)
    .map((id) => {
      const a = stallAgg.get(id);
      const hours = round2(hoursByStall.get(id) ?? 0);
      const c = closingByStall.get(id);
      const gap = c ? c.lines.reduce((n, l) => n + Math.max(0, l.gap), 0) : 0;
      let peak: string | null = null;
      for (const [h, q] of Array.from(a?.byHour.entries() ?? [])) if (!peak || q > (a!.byHour.get(peak) ?? 0)) peak = h;
      return {
        stall_id: id,
        name: stallNames.get(id) ?? "דוכן",
        revenue: round2(a?.revenue ?? 0),
        bouquets: a?.bouquets ?? 0,
        hours,
        perHour: hours > 0 ? round2((a?.revenue ?? 0) / hours) : null,
        peakHour: peak,
        gap,
        gapNote: c?.gap_note ?? null,
        cashGap: round2(c?.cashGap ?? 0),
      };
    })
    .filter((s) => s.revenue > 0 || s.bouquets > 0 || s.gap > 0 || s.cashGap !== 0)
    .sort((a, b) => b.revenue - a.revenue);

  // ---- Discounts and donations ----
  let discount = 0;
  for (const s of input.stallSales) {
    if (s.status === "cancelled") continue;
    for (const it of orderItems(s as unknown as OrderRow)) {
      const list = num(productById.get(it.productId)?.price_standard);
      if (list > it.price) discount += (list - it.price) * it.qty;
    }
  }
  const donated = input.closings.reduce((n, c) => n + c.lines.reduce((m, l) => m + l.donated, 0), 0);

  // ---- Customers (website orders) ----
  const thisWeek = webPhones(input.orders);
  const seenBefore = new Set(input.historyWeeks.flatMap((w) => Array.from(webPhones(w).keys())));
  const gone = missingRegulars(input.orders, input.historyWeeks);
  const returning = Array.from(thisWeek.keys()).filter((p) => seenBefore.has(p)).length;
  const fresh = thisWeek.size - returning;

  // ---- Supplier: ordered against arrived ----
  const supplier = input.supplierLines
    .filter((l) => l.final_qty > 0 || (l.received_qty ?? 0) > 0)
    .map((l) => ({
      title: productById.get(l.product_id)?.title ?? "זר",
      ordered: l.final_qty,
      arrived: l.received_qty ?? l.final_qty,
    }));

  // ---- Orders for later Fridays ----
  const aheadMap = new Map<string, { orders: number; bouquets: number }>();
  for (const o of input.ahead) {
    if (o.status === "cancelled") continue;
    const a = aheadMap.get(o.for_friday) ?? { orders: 0, bouquets: 0 };
    a.orders += 1;
    a.bouquets += orderItems(o as unknown as OrderRow).reduce((n, it) => n + it.qty, 0);
    aheadMap.set(o.for_friday, a);
  }
  const ahead = Array.from(aheadMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([friday, a]) => ({ friday, ...a }));

  // ---- Sales by seller (owner only) ----
  const sellerAgg = new Map<string, { sales: number; revenue: number }>();
  for (const s of input.stallSales) {
    if (s.status === "cancelled" || !s.sold_by) continue;
    const a = sellerAgg.get(s.sold_by) ?? { sales: 0, revenue: 0 };
    a.sales += 1;
    a.revenue += num(s.total_amount);
    sellerAgg.set(s.sold_by, a);
  }
  const sellers = Array.from(sellerAgg.entries())
    .map(([id, a]) => ({ name: input.names.get(id) ?? "עובד", sales: a.sales, revenue: round2(a.revenue) }))
    .sort((a, b) => b.revenue - a.revenue);

  // ---- Big numbers ----
  const gapTotal = stalls.reduce((n, s) => n + s.gap, 0);
  const big = {
    sales: round2(input.finance.revenue.total),
    salesTrend: trend(input.finance.revenue.total, input.previous.map((f) => f.revenue.total)),
    net: round2(input.finance.netProfit),
    netTrend: trend(input.finance.netProfit, input.previous.map((f) => f.netProfit)),
    gap: gapTotal,
  };

  // ---- News: what really stands out, most important first ----
  const news: NewsCard[] = [];
  const short = stalls.filter((s) => s.cashGap < 0).sort((a, b) => a.cashGap - b.cashGap);
  if (short.length > 0) {
    news.push({
      key: "cash",
      tone: "bad",
      title: short.length === 1 ? `חסרים ${shekels(-short[0].cashGap)} בקופה של ${short[0].name}` : `חסר כסף בקופה ב-${short.length} דוכנים`,
      text: short.length === 1 ? (short[0].gapNote ? `הסבר מהסגירה: ${short[0].gapNote}` : "בלי הסבר בסגירת שישי.") : short.map((s) => `${s.name}: ${shekels(-s.cashGap)}`).join(", "),
    });
  }
  const bigGap = stalls.filter((s) => s.gap >= GAP_NEEDS_NOTE).sort((a, b) => b.gap - a.gap)[0];
  if (bigGap) {
    news.push({
      key: "gap",
      tone: "bad",
      title: `פער של ${bigGap.gap} זרים ב${bigGap.name}`,
      text: bigGap.gapNote ? `הסבר מהסגירה: ${bigGap.gapNote}` : "בלי הסבר בסגירת שישי.",
    });
  }
  const early = bouquets.filter((b) => b.soldOutAt && b.soldOutAt.slice(0, 5) < EARLY_SELLOUT).sort((a, b) => a.soldOutAt!.localeCompare(b.soldOutAt!))[0];
  if (early) {
    const [time, stall] = early.soldOutAt!.split(" · ");
    news.push({ key: "sellout", tone: "info", title: `${early.title} נגמר ב-${time}${stall ? ` ב${stall}` : ""}`, text: "כדאי לשקול להזמין ממנו יותר בשבוע הבא." });
  }
  const preSold = input.supplierLines.find((l) => {
    const pre = byProduct.get(l.product_id)?.website ?? 0;
    return l.final_qty > 0 && pre >= l.final_qty;
  });
  if (preSold) {
    const title = productById.get(preSold.product_id)?.title ?? "זר";
    news.push({ key: "presold", tone: "good", title: `${title} נמכר כולו מראש באתר`, text: "לדוכנים לא נשאר ממנו. כדאי להזמין יותר." });
  }
  const share = websiteShare(input.finance);
  const prevShares = input.previous.map(websiteShare).filter((v): v is number => v !== null);
  if (share !== null && prevShares.length >= 2) {
    const avg = prevShares.reduce((s, v) => s + v, 0) / prevShares.length;
    const diff = Math.round((share - avg) * 100);
    if (Math.abs(diff) >= SHARE_NEWS_POINTS) {
      news.push({
        key: "share",
        tone: diff > 0 ? "good" : "bad",
        title: `${Math.round(share * 100)}% מההזמנות הגיעו מהאתר`,
        text: `${diff > 0 ? "עלייה" : "ירידה"} מול ממוצע ${prevShares.length} השבועות הקודמים (${Math.round(avg * 100)}%).`,
      });
    }
  }
  if (gone.length > 0) {
    news.push({
      key: "gone",
      tone: "info",
      title: gone.length === 1 ? `${gone[0].name}, לקוח קבוע, לא הזמין השבוע` : `${gone.length} לקוחות קבועים לא הזמינו השבוע`,
      text: gone.length === 1 ? "אולי שווה הודעה קטנה." : gone.slice(0, 3).map((g) => g.name).join(", ") + (gone.length > 3 ? " ועוד" : ""),
    });
  }
  const aheadOrders = ahead.reduce((n, a) => n + a.orders, 0);
  if (aheadOrders > 0) {
    news.push({ key: "ahead", tone: "good", title: `${aheadOrders} הזמנות כבר נכנסו לשבועות הבאים`, text: `${ahead.reduce((n, a) => n + a.bouquets, 0)} זרים.` });
  }
  if (news.length === 0) {
    const t = big.salesTrend;
    news.push({
      key: "quiet",
      tone: "info",
      title: "שבוע רגיל",
      text:
        t.pct === null
          ? "אין משהו חריג השבוע."
          : `המכירות ${t.dir === "up" ? "מעל " : t.dir === "down" ? "מתחת ל" : "כמו "}ממוצע השבועות הקודמים${t.dir === "flat" ? "" : ` (${t.pct > 0 ? "+" : ""}${t.pct}%)`}.`,
    });
  }

  return {
    weekStart: input.weekStart,
    friday: input.friday,
    news: news.slice(0, 4),
    big,
    bouquets: bouquets.length ? bouquets : null,
    stalls: stalls.length ? stalls : null,
    discounts: discount > 0 || donated > 0 ? { amount: round2(discount), donated } : null,
    customers: thisWeek.size > 0 || gone.length > 0 ? { returning, fresh, gone } : null,
    supplier: supplier.length ? supplier : null,
    ahead: ahead.length ? ahead : null,
    sellers: sellers.length ? sellers : null,
  };
}
