import { describe, expect, it } from "vitest";
import { buildBouquetStats, sortBouquets } from "./bouquet-stats";

const weeks = [
  { weekStart: "2026-12-06", friday: "2026-12-11", from: "2026-12-05T18:00:00Z", to: "2026-12-12T18:00:00Z" },
  { weekStart: "2026-12-13", friday: "2026-12-18", from: "2026-12-12T18:00:00Z", to: "2026-12-19T18:00:00Z" },
];
const products = [
  { id: "a", title: "אביב", cost_price: 20 },
  { id: "b", title: "ורדים", cost_price: 30 },
];
const stalls = [{ id: "s1", name: "מרכז" }] as never;
const order = (id: string, at: string, items: unknown[], extra: Record<string, unknown> = {}) => ({ id, created_at: at, status: "paid", total_amount: 0, items, ...extra });

describe("buildBouquetStats", () => {
  const stats = buildBouquetStats({
    weeks,
    products,
    stalls,
    orders: [
      order("1", "2026-12-11T09:00:00Z", [{ productId: "a", title: "אביב", qty: 2, price: 60 }], { order_type: "stall", stall_id: "s1" }),
      order("2", "2026-12-17T09:00:00Z", [{ productId: "a", title: "אביב", qty: 1, price: 60 }, { productId: "b", title: "ורדים", qty: 1, price: 80 }]),
      order("3", "2026-12-17T10:00:00Z", [{ productId: "b", title: "ורדים", qty: 5, price: 80 }], { status: "cancelled" }),
      order("4", "2026-11-01T10:00:00Z", [{ productId: "b", title: "ורדים", qty: 5, price: 80 }]),
    ],
    supplierLines: [
      { week_start: "2026-12-06", product_id: "a", preorder_qty: 0, extra_qty: 0, final_qty: 4, received_qty: null },
      { week_start: "2026-12-13", product_id: "a", preorder_qty: 0, extra_qty: 0, final_qty: 4, received_qty: 2 },
    ],
  });

  it("counts each bouquet by channel, week and stall, without cancelled or outside orders", () => {
    const a = stats.bouquets.find((b) => b.product_id === "a")!;
    expect(a).toMatchObject({ qty: 3, revenue: 180, cost: 60, profit: 120, stalls: 2, website: 1, came: 6, soldPct: 50, trend: [2, 1] });
    expect(a.topStall).toEqual({ name: "מרכז", qty: 2 });
    expect(a.byStall).toEqual([{ name: "מרכז", qty: 2 }]);
    const b = stats.bouquets.find((x) => x.product_id === "b")!;
    expect(b).toMatchObject({ qty: 1, came: null, soldPct: null, topStall: null });
    expect(stats.totals).toMatchObject({ qty: 4, revenue: 260, soldPct: 50 });
  });

  it("sorts by the picked number", () => {
    expect(sortBouquets(stats.bouquets, "revenue").map((b) => b.product_id)).toEqual(["a", "b"]);
    expect(sortBouquets(stats.bouquets, "soldPct")[0].product_id).toBe("a");
  });
});
