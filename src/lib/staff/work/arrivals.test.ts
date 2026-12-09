import { describe, expect, it } from "vitest";
import { applySubstitute, arrivalSaves, sameDrop, surplusStall } from "@/lib/staff/work/arrivals";

describe("driver: what arrived (stock plan §5.3, decision 9)", () => {
  it("a similar bouquet came instead: the ordered one goes down, the other up", () => {
    expect(applySubstitute({ lis: 40, spring: 35 }, "lis", "spring", 5)).toEqual({ lis: 35, spring: 40 });
  });

  it("instead of a bouquet that wasn't ordered: it starts from 0 (or its own base)", () => {
    expect(applySubstitute({ lis: 40 }, "lis", "rose", 10)).toEqual({ lis: 30, rose: 10 });
    expect(applySubstitute({ lis: 40 }, "lis", "spring", 10, 35)).toEqual({ lis: 30, spring: 45 });
  });

  it("never more than what is there, never the same bouquet, nothing for 0", () => {
    expect(applySubstitute({ lis: 3 }, "lis", "rose", 10)).toEqual({ lis: 0, rose: 3 });
    const g = { lis: 3 };
    expect(applySubstitute(g, "lis", "lis", 2)).toBe(g);
    expect(applySubstitute(g, "lis", "rose", 0)).toBe(g);
  });

  it("saves what grew first, then what went down; unchanged ones are left out", () => {
    const start = { lis: 40, spring: 35, lily: 5 };
    expect(arrivalSaves({ lis: 35, spring: 35, lily: 5, rose: 5 }, start)).toEqual([
      { product_id: "rose", received_qty: 5 },
      { product_id: "lis", received_qty: 35 },
    ]);
  });
});

describe("surplusStall", () => {
  it("picks the stall that got the most of this bouquet", () => {
    expect(surplusStall({ a: { p: 3 }, b: { p: 7 }, c: { q: 20 } }, "p", ["a", "b", "c"])).toBe("b");
  });
  it("on a tie, the stall with the most bouquets in all", () => {
    expect(surplusStall({ a: { p: 2, q: 1 }, b: { p: 2, q: 9 } }, "p", ["a", "b"])).toBe("b");
  });
  it("no split yet: the first stall; no stalls: null", () => {
    expect(surplusStall({}, "p", ["a", "b"])).toBe("a");
    expect(surplusStall({}, "p", [])).toBeNull();
  });
});

describe("sameDrop: opening the stall marks the drop when it differs", () => {
  it("no drop yet: not the same (the opening saves it)", () => {
    expect(sameDrop(null, { a: 3 })).toBe(false);
  });
  it("same numbers, zeros ignored: the same", () => {
    expect(sameDrop({ a: 3, b: 0 }, { a: 3 })).toBe(true);
  });
  it("the seller fixed one: not the same", () => {
    expect(sameDrop({ a: 3, b: 2 }, { a: 3, b: 1 })).toBe(false);
  });
});
