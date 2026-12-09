import { describe, expect, it } from "vitest";
import { addItems, closingLines, closingTotals, dropDeltas, expectedCash, gapNeedsNote, lineGap, spreadTotal } from "./closing";

const products = [
  { id: "a", title: "ורדים" },
  { id: "b", title: "חמניות" },
  { id: "c", title: "לא היה" },
];
const empty = { transfersIn: {}, transfersOut: {}, orders: {} };

describe("driver drop", () => {
  it("moves the stall stock by the difference from the plan", () => {
    expect(dropDeltas({ a: 10, b: 5 }, { a: 8, b: 5, c: 2 })).toEqual([
      { product_id: "a", delta: -2 },
      { product_id: "c", delta: 2 },
    ]);
  });
  it("nothing changes when the driver drops the plan", () => {
    expect(dropDeltas({ a: 3 }, { a: 3 })).toEqual([]);
  });
});

describe("Friday closing", () => {
  it("pre-fills donated with what is left, so the gap starts at zero", () => {
    const lines = closingLines({ products, dropped: { a: 10, b: 4 }, sold: { a: 6, b: 4 }, ...empty });
    expect(lines.map((l) => [l.product_id, l.donated, l.gap])).toEqual([
      ["a", 4, 0],
      ["b", 0, 0],
    ]);
  });

  it("skips bouquets that never were at the stall", () => {
    expect(closingLines({ products, dropped: { a: 1 }, sold: {}, ...empty }).map((l) => l.product_id)).toEqual(["a"]);
  });

  it("counts transfers and customer orders", () => {
    const [l] = closingLines({
      products,
      dropped: { a: 10 },
      transfersIn: { a: 2 },
      transfersOut: { a: 3 },
      sold: { a: 4 },
      orders: { a: 1 },
    });
    expect(l.donated).toBe(4);
    expect(l.gap).toBe(0);
  });

  it("sold beyond the list shows as a negative gap, donated never below zero", () => {
    const [l] = closingLines({ products, dropped: { a: 2 }, sold: { a: 5 }, ...empty });
    expect(l.donated).toBe(0);
    expect(l.gap).toBe(-3);
  });

  it("uses what the ops manager saved, and the gap follows", () => {
    const [l] = closingLines({ products, dropped: { a: 10 }, sold: { a: 5 }, ...empty, savedDonated: { a: 1 } });
    expect(l.donated).toBe(1);
    expect(l.gap).toBe(4);
  });

  it("asks for a note from 3 bouquets either way", () => {
    const lines = (gaps: number[]) =>
      gaps.map((g, i) => ({ product_id: String(i), title: "", dropped: 5, transfers_in: 0, transfers_out: 0, sold: 0, orders: 0, donated: 5 - g, gap: g }));
    expect(gapNeedsNote(lines([1, 1]))).toBe(false);
    expect(gapNeedsNote(lines([2, 1]))).toBe(true);
    expect(gapNeedsNote(lines([-3]))).toBe(true);
    expect(closingTotals(lines([2, -1]))).toMatchObject({ missing: 2, extra: 1, gap: 1 });
  });

  it("line gap formula", () => {
    expect(lineGap({ product_id: "a", title: "", dropped: 10, transfers_in: 1, transfers_out: 2, sold: 3, orders: 1, donated: 2 })).toBe(3);
  });
});

describe("expected cash", () => {
  it("cash stall sales and cash pickups handed over, not deliveries or cancelled", () => {
    expect(
      expectedCash([
        { order_type: "stall", status: "completed", payment_method: "cash", total_amount: 50 },
        { order_type: "stall", status: "cancelled", payment_method: "cash", total_amount: 99 },
        { order_type: "stall", status: "completed", payment_method: "bit", total_amount: 70 },
        { order_type: "preorder", status: "completed", payment_method: "cash", total_amount: "80", fulfillment_type: "pickup" },
        { order_type: "preorder", status: "approved", payment_method: "cash", total_amount: 40, fulfillment_type: "pickup" },
        { order_type: "live", status: "completed", payment_method: "cash", total_amount: 60, fulfillment_type: "delivery" },
      ]),
    ).toBe(130);
  });
});

describe("order items", () => {
  it("adds qty per product and ignores junk", () => {
    expect(addItems({}, [{ productId: "a", qty: 2 }, { productId: "a", qty: 1 }, { qty: 3 }, null])).toEqual({ a: 3 });
    expect(addItems({}, "x")).toEqual({});
  });
});

describe("spreadTotal", () => {
  it("keeps each stall's number when the total is unchanged", () => {
    expect(spreadTotal({ a: 3, b: 5 }, 8)).toEqual({ a: 3, b: 5 });
  });
  it("puts more on the stall with the biggest weight", () => {
    expect(spreadTotal({ a: 3, b: 5 }, 10, { a: 20, b: 10 })).toEqual({ a: 5, b: 5 });
  });
  it("takes less from the biggest first, never below 0", () => {
    expect(spreadTotal({ a: 3, b: 5 }, 1)).toEqual({ a: 1, b: 0 });
    expect(spreadTotal({ a: 3, b: 5 }, 0)).toEqual({ a: 0, b: 0 });
  });
  it("works with shekels", () => {
    expect(spreadTotal({ a: 120.5, b: 300 }, 400)).toEqual({ a: 120.5, b: 279.5 });
  });
});
