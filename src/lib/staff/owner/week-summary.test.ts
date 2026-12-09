import { describe, expect, it } from "vitest";
import { buildWeekSummary, missingRegulars, phoneKey, trend, type SummaryInput } from "./week-summary";
import type { WeekFinance, OrderRow } from "./week-math";

const ROSE = "rose";
const TULIP = "tulip";
const CENTER = "s1";
const NORTH = "s2";

function fin(p: Partial<WeekFinance> & { total?: number; net?: number } = {}): WeekFinance {
  return {
    ordersCount: 0,
    websiteOrdersCount: p.websiteOrdersCount ?? 0,
    stallSalesCount: p.stallSalesCount ?? 0,
    revenue: { preorder: 0, live: 0, manual: 0, website: 0, stalls: 0, total: p.total ?? 0 },
    supplierCost: 0,
    supplierCostBasis: "order",
    expenses: { total: 0 } as WeekFinance["expenses"],
    payroll: 0,
    grossProfit: 0,
    netProfit: p.net ?? 0,
  };
}

const web = (phone: string, name: string, items = [{ productId: ROSE, title: "ורדים", qty: 1, price: 100 }]): OrderRow => ({
  id: `${phone}-${Math.random()}`,
  created_at: "2026-12-08T10:00:00Z",
  status: "approved",
  order_type: "preorder",
  total_amount: 100,
  items,
  customer_phone: phone,
  customer_name: name,
});

function base(p: Partial<SummaryInput> = {}): SummaryInput {
  return {
    weekStart: "2026-12-06",
    friday: "2026-12-11",
    finance: fin({ total: 1000, net: 300 }),
    previous: [fin({ total: 1000, net: 300 }), fin({ total: 1000, net: 300 })],
    orders: [],
    historyWeeks: [],
    stallSales: [],
    products: [
      { id: ROSE, title: "ורדים", cost_price: 40, price_standard: 100 },
      { id: TULIP, title: "טוליפים", cost_price: 30, price_standard: 80 },
    ],
    stalls: [
      { id: CENTER, name: "מרכז" },
      { id: NORTH, name: "צפון" },
    ],
    shifts: [],
    closings: [],
    supplierLines: [],
    ahead: [],
    names: new Map([["e1", "נועה"]]),
    ...p,
  };
}

const line = (product_id: string, l: Partial<{ dropped: number; sold: number; orders: number; donated: number; gap: number }>) => ({
  product_id,
  title: "",
  dropped: l.dropped ?? 0,
  transfers_in: 0,
  transfers_out: 0,
  sold: l.sold ?? 0,
  orders: l.orders ?? 0,
  donated: l.donated ?? 0,
  gap: l.gap ?? 0,
});

describe("weekly summary (stock plan §5.7)", () => {
  it("a quiet week still opens with one card, and hides every empty section", () => {
    const s = buildWeekSummary(base());
    expect(s.news).toHaveLength(1);
    expect(s.news[0].key).toBe("quiet");
    expect(s.bouquets).toBeNull();
    expect(s.stalls).toBeNull();
    expect(s.discounts).toBeNull();
    expect(s.customers).toBeNull();
    expect(s.supplier).toBeNull();
    expect(s.ahead).toBeNull();
    expect(s.sellers).toBeNull();
  });

  it("shows at most 4 news cards, the stall gap first", () => {
    const regular = [web("0501", "דנה")];
    const s = buildWeekSummary(
      base({
        finance: fin({ total: 1000, websiteOrdersCount: 9, stallSalesCount: 1 }),
        previous: [fin({ websiteOrdersCount: 1, stallSalesCount: 9 }), fin({ websiteOrdersCount: 1, stallSalesCount: 9 })],
        orders: [web("0509", "חדש")],
        historyWeeks: [regular, regular, regular, regular],
        closings: [{ stall_id: CENTER, lines: [line(ROSE, { dropped: 10, sold: 5, gap: 5 })], gap_note: "העברה שלא נרשמה" }],
        supplierLines: [{ product_id: ROSE, preorder_qty: 1, extra_qty: 0, final_qty: 1 }],
        ahead: [{ for_friday: "2026-12-18", items: [{ productId: ROSE, qty: 2 }], status: "approved" }],
      }),
    );
    expect(s.news.length).toBe(4);
    expect(s.news[0]).toMatchObject({ key: "gap", title: "פער של 5 זרים במרכז" });
    expect(s.news.map((n) => n.key)).toContain("presold");
  });

  it("an early sell-out names the time and the stall", () => {
    const s = buildWeekSummary(
      base({
        orders: [
          { id: "a", created_at: "2026-12-11T07:10:00Z", status: "completed", order_type: "stall", total_amount: 400, items: [{ productId: TULIP, title: "טוליפים", qty: 5, price: 80 }] },
        ],
        stallSales: [
          { created_at: "2026-12-11T07:10:00Z", stall_id: CENTER, items: [{ productId: TULIP, title: "טוליפים", qty: 4, price: 80 }], total_amount: 320, status: "completed" },
          { created_at: "2026-12-11T08:40:00Z", stall_id: CENTER, items: [{ productId: TULIP, title: "טוליפים", qty: 1, price: 80 }], total_amount: 80, status: "completed" },
        ],
        closings: [{ stall_id: CENTER, lines: [line(TULIP, { dropped: 5, sold: 5 })] }],
      }),
    );
    expect(s.news[0]).toMatchObject({ key: "sellout", title: "טוליפים נגמר ב-10:40 במרכז" });
    expect(s.bouquets?.[0].soldOutAt).toBe("10:40 · מרכז");
  });

  it("works out profit per bouquet, stall sales per hour, discounts and sellers", () => {
    const s = buildWeekSummary(
      base({
        orders: [
          web("0501", "דנה", [{ productId: ROSE, title: "ורדים", qty: 2, price: 100 }]),
          { id: "st", created_at: "2026-12-11T08:00:00Z", status: "completed", order_type: "stall", total_amount: 60, items: [{ productId: TULIP, title: "טוליפים", qty: 1, price: 60 }] },
        ],
        stallSales: [
          { created_at: "2026-12-11T08:00:00Z", stall_id: NORTH, items: [{ productId: TULIP, title: "טוליפים", qty: 1, price: 60 }], total_amount: 60, status: "completed", sold_by: "e1" },
        ],
        shifts: [{ employee_id: "e1", work_date: "2026-12-11", start_time: "08:00", end_time: "12:00", stall_id: NORTH }],
        closings: [{ stall_id: NORTH, lines: [line(TULIP, { dropped: 3, sold: 1, donated: 2 })] }],
      }),
    );
    expect(s.bouquets?.find((b) => b.product_id === ROSE)).toMatchObject({ website: 2, revenue: 200, cost: 80, profit: 120 });
    expect(s.stalls?.[0]).toMatchObject({ name: "צפון", revenue: 60, hours: 4, perHour: 15, peakHour: "10:00" });
    expect(s.discounts).toEqual({ amount: 20, donated: 2 });
    expect(s.sellers).toEqual([{ name: "נועה", sales: 1, revenue: 60 }]);
  });

  it("finds regular customers who did not order this week", () => {
    const dana = web("050-1234567", "דנה");
    const s = buildWeekSummary(base({ orders: [web("0509999999", "חדש")], historyWeeks: [[dana], [dana], [dana], []] }));
    expect(s.customers).toEqual({ returning: 0, fresh: 1, gone: [{ name: "דנה", phone: "0501234567" }] });
  });

  it("trend against the average of the weeks before", () => {
    expect(trend(1200, [1000, 1000])).toEqual({ dir: "up", pct: 20 });
    expect(trend(980, [1000])).toEqual({ dir: "flat", pct: -2 });
    expect(trend(500, [])).toEqual({ dir: "flat", pct: null });
    expect(phoneKey("+972-50-123-4567")).toBe("0501234567");
  });
});

describe("regular customers who didn't order this week", () => {
  const o = (phone: string, name = "דנה", extra: Partial<OrderRow> = {}) =>
    ({ id: phone + name, created_at: "2026-12-01T10:00:00Z", status: "approved", order_type: "preorder", total_amount: 50, customer_phone: phone, customer_name: name, ...extra }) as OrderRow;

  it("ordered in 3 of the weeks before and not this week", () => {
    const history = [[o("0501111111", "דנה כהן")], [o("050-111-1111")], [o("0501111111"), o("0522222222", "יוסי")], []];
    expect(missingRegulars([], history)).toEqual([{ name: "דנה כהן", phone: expect.any(String) }]);
    expect(missingRegulars([o("0501111111")], history)).toEqual([]);
  });

  it("a cancelled order this week doesn't count as ordering; a stall sale never counts", () => {
    const history = [[o("0501111111")], [o("0501111111")], [o("0501111111")]];
    expect(missingRegulars([o("0501111111", "דנה", { status: "cancelled" })], history)).toHaveLength(1);
    const stallOnly = [[o("0501111111", "דנה", { order_type: "stall" })], [o("0501111111", "דנה", { order_type: "stall" })], [o("0501111111", "דנה", { order_type: "stall" })]];
    expect(missingRegulars([], stallOnly)).toEqual([]);
  });
});
