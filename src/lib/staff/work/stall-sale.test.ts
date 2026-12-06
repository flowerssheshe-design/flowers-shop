import { describe, expect, it } from "vitest";
import {
  allocateTaken,
  findDuplicateSale,
  overListUnits,
  returnByProduct,
  saleSignature,
  summarizeSales,
  type StallOrderItem,
} from "./sales";

const item = (productId: string, qty: number, price = 50): StallOrderItem => ({
  productId,
  title: productId,
  qty,
  price,
  image_url: null,
});

describe("stall never blocks: what came off the list", () => {
  it("takes everything when the list has enough", () => {
    const out = allocateTaken([item("a", 2)], new Map([["a", 2]]), "from_stall");
    expect(out[0].from_stall).toBe(2);
    expect(overListUnits(out)).toBe(0);
  });

  it("records the rest as beyond the list", () => {
    const out = allocateTaken([item("a", 3)], new Map([["a", 1]]), "from_stall");
    expect(out[0].from_stall).toBe(1);
    expect(overListUnits(out)).toBe(2);
  });

  it("sells even when the list says zero", () => {
    const out = allocateTaken([item("a", 1)], new Map(), "from_stall");
    expect(out[0].from_stall).toBe(0);
    expect(overListUnits(out)).toBe(1);
  });

  it("splits the taken units over two prices of the same bouquet in order", () => {
    const out = allocateTaken([item("a", 2, 50), item("a", 2, 30)], new Map([["a", 3]]), "from_stall");
    expect(out.map((i) => i.from_stall)).toEqual([2, 1]);
  });

  it("undo gives back only what came off; old sales without the field give back qty", () => {
    const sold = allocateTaken([item("a", 3), item("b", 1)], new Map([["a", 1], ["b", 1]]), "from_stall");
    expect(Object.fromEntries(returnByProduct(sold, "from_stall"))).toEqual({ a: 1, b: 1 });
    expect(Object.fromEntries(returnByProduct([item("a", 2)], "from_general"))).toEqual({ a: 2 });
  });
});

describe("double tap", () => {
  const now = new Date("2026-12-11T08:00:10Z");
  const recent = (secondsAgo: number, method = "cash", items = [item("a", 1)], status = "completed") => ({
    created_at: new Date(now.getTime() - secondsAgo * 1000).toISOString(),
    payment_method: method,
    items,
    status,
  });

  it("finds the same sale a moment ago", () => {
    expect(findDuplicateSale([recent(2)], "cash", [item("a", 1)], now)).not.toBeNull();
  });

  it("ignores an older sale, another method, another qty or price, or a cancelled one", () => {
    expect(findDuplicateSale([recent(30)], "cash", [item("a", 1)], now)).toBeNull();
    expect(findDuplicateSale([recent(2, "bit")], "cash", [item("a", 1)], now)).toBeNull();
    expect(findDuplicateSale([recent(2)], "cash", [item("a", 2)], now)).toBeNull();
    expect(findDuplicateSale([recent(2)], "cash", [item("a", 1, 30)], now)).toBeNull();
    expect(findDuplicateSale([recent(2, "cash", [item("a", 1)], "cancelled")], "cash", [item("a", 1)], now)).toBeNull();
  });

  it("does not depend on item order", () => {
    expect(saleSignature("bit", [item("a", 1), item("b", 2)])).toBe(saleSignature("bit", [item("b", 2), item("a", 1)]));
  });
});

describe("PayBox at the stall", () => {
  it("is counted on its own", () => {
    const s = summarizeSales([{ status: "completed", total_amount: 40, payment_method: "paybox", items: [{ qty: 1 }] }]);
    expect(s.paybox).toBe(40);
    expect(s.other).toBe(0);
  });
});
