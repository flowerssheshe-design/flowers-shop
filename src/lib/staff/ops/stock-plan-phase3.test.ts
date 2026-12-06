import { describe, expect, it } from "vitest";
import { computeSplit, sharesFromSales } from "./stall-split";
import { computeSupplierLines, stallForecast } from "@/lib/staff/owner/supplier";
import { effectivePhase, resolveStoreMode } from "@/lib/staff/owner/store-mode";

describe("Thursday suggestion by stall sales", () => {
  it("gives each stall its share, adding up to 100", () => {
    const s = sharesFromSales(["a", "b", "c"], { a: 30, b: 10, c: 0 });
    expect(s.a).toBeCloseTo(75);
    expect(s.b).toBeCloseTo(25);
    expect(s.c).toBeCloseTo(0);
    expect(Object.values(s).reduce((x, y) => x + y, 0)).toBeCloseTo(100);
  });

  it("no sales at all = equal split", () => {
    expect(sharesFromSales(["a", "b"], {})).toEqual({});
  });

  it("splits the free stock by those shares without losing a bouquet", () => {
    const stalls = [
      { id: "a", is_pickup_point: true },
      { id: "b", is_pickup_point: true },
      { id: "c", is_pickup_point: false },
    ];
    const percents = sharesFromSales(["a", "b", "c"], { a: 2, b: 1, c: 1 });
    const split = computeSplit({
      mode: "percent",
      stalls,
      productIds: ["p"],
      live: new Map([["p", 10]]),
      plan: new Map(),
      percents,
      pickups: new Map(),
      locked: false,
      lockedStock: new Map(),
    }).get("p")!;
    expect(split.stallFree).toEqual({ a: 5, b: 3, c: 2 });
  });
});

describe("Tuesday supplier list", () => {
  const products = [
    { id: "x", title: "ורדים", is_active: true, default_order_qty: 4, order_mode: "extra", sort_order: 1 },
    { id: "y", title: "חמניות", is_active: true, default_order_qty: 6, order_mode: "total", sort_order: 2 },
  ] as never[];

  it("forecast from earlier orders until weeks are closed on the new page", () => {
    const f = stallForecast({
      cleanWeeks: [new Map([["x", 99]])], // one clean week is not enough
      pastLines: [
        { week_start: "w1", product_id: "x", final_qty: 20, preorder_qty: 5 },
        { week_start: "w2", product_id: "x", final_qty: 14, preorder_qty: 4 },
        { week_start: "w2", product_id: "y", final_qty: 3, preorder_qty: 5 },
      ],
    });
    expect(f.get("x")).toBe(13); // (15 + 10) / 2 weeks, rounded
    expect(f.get("y")).toBe(0);
  });

  it("forecast from stall sales once two weeks were closed", () => {
    const f = stallForecast({ cleanWeeks: [new Map([["x", 10]]), new Map([["x", 13], ["y", 2]])], pastLines: [] });
    expect(f.get("x")).toBe(12);
    expect(f.get("y")).toBe(1);
  });

  it("no history: nothing to suggest", () => {
    expect(stallForecast({ cleanWeeks: [], pastLines: [] }).size).toBe(0);
  });

  it("a new line suggests website orders + the stall forecast; saved lines keep their numbers", () => {
    const lines = computeSupplierLines(products, new Map([["x", 3]]), [], false, new Map([["x", 12]]));
    const x = lines.find((l) => l.product_id === "x")!;
    expect(x).toMatchObject({ mode: "extra", extra_qty: 12, final_qty: 15, forecast: 12 });
    // No forecast for y: the bouquet's default.
    expect(lines.find((l) => l.product_id === "y")).toMatchObject({ mode: "total", extra_qty: 6, forecast: null });
    const saved = computeSupplierLines(products, new Map(), [{ product_id: "x", preorder_qty: 0, extra_qty: 2, final_qty: 2 }], false, new Map([["x", 12]]));
    expect(saved.find((l) => l.product_id === "x")).toMatchObject({ extra_qty: 2, final_qty: 2, forecast: 12 });
  });
});

describe("\"נשלח לספק\" switches the website", () => {
  it("live as soon as the order is marked sent, even before the fallback time", () => {
    expect(effectivePhase("preorder", "2026-12-08T18:00:00Z")).toBe("live");
    expect(resolveStoreMode("auto", effectivePhase("preorder", "2026-12-08T18:00:00Z"))).toBe("realtime");
  });
  it("otherwise the clock (the fallback) decides", () => {
    expect(effectivePhase("preorder", null)).toBe("preorder");
    expect(effectivePhase("live", null)).toBe("live");
  });
});

import { orderFixStockDelta, supplierStage } from "@/lib/staff/owner/supplier";

describe("supplier list approval", () => {
  it("draft → sent for approval → approved", () => {
    expect(supplierStage(null, null)).toBe("draft");
    expect(supplierStage("2026-12-08T10:00:00Z", null)).toBe("proposed");
    expect(supplierStage("2026-12-08T10:00:00Z", "2026-12-08T21:00:00Z")).toBe("approved");
    // Approved by itself at the deadline without a proposal.
    expect(supplierStage(null, "2026-12-08T21:00:00Z")).toBe("approved");
  });

  it("the owner's fix after approval moves the website stock by the difference", () => {
    expect(orderFixStockDelta({ final_qty: 20 }, 24)).toBe(4);
    expect(orderFixStockDelta({ final_qty: 20, received_qty: null }, 17)).toBe(-3);
  });

  it("once the driver wrote what arrived, a fix no longer moves the stock", () => {
    expect(orderFixStockDelta({ final_qty: 20, received_qty: 19 }, 24)).toBe(0);
  });
});
