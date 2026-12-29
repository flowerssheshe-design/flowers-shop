import { describe, expect, it } from "vitest";
import { fridayStaffing, scheduleDone, splitDone } from "./task-status";

describe("ops week task pills", () => {
  it("the split is not done on Tuesday before anything was ordered (nothing came, nothing to split)", () => {
    expect(splitDone({ lockedAt: null, supplierOrdered: false, products: [] })).toBe(false);
    expect(splitDone({ lockedAt: null, supplierOrdered: false, products: [{ live: 0, plan: {} }] })).toBe(false);
    expect(splitDone({ lockedAt: null, supplierOrdered: true, products: [{ live: 0, plan: {} }] })).toBe(false);
  });

  it("not done until a split was saved after the supplier order", () => {
    expect(splitDone({ lockedAt: null, supplierOrdered: true, products: [{ live: 10, plan: {} }] })).toBe(false);
    expect(splitDone({ lockedAt: null, supplierOrdered: true, products: [{ live: 10, plan: { a: 4 } }] })).toBe(false);
    expect(splitDone({ lockedAt: null, supplierOrdered: true, products: [{ live: 10, plan: { a: 4, b: 6 } }] })).toBe(true);
    // More was ordered after the split was saved: not done until the extra is split too.
    expect(splitDone({ lockedAt: null, supplierOrdered: true, products: [{ live: 10, toSplit: 14, plan: { a: 4, b: 6 } }] })).toBe(false);
    // A split saved before the supplier order doesn't count yet.
    expect(splitDone({ lockedAt: null, supplierOrdered: false, products: [{ live: 10, plan: { a: 10 } }] })).toBe(false);
  });

  it("locked stalls are done", () => {
    expect(splitDone({ lockedAt: "2026-12-10T20:00:00Z", supplierOrdered: true, products: [] })).toBe(true);
  });

  it("counts who is staffed; with no folder chosen the driver folds", () => {
    const stalls = [{ people: [1] }, { people: [] }, { people: [] }];
    expect(fridayStaffing({ stalls, driver: {}, folder: null, courier: null })).toEqual({ filled: 3, places: 6 });
    expect(fridayStaffing({ stalls, driver: null, folder: null, courier: {} })).toEqual({ filled: 2, places: 6 });
    expect(fridayStaffing({ stalls, driver: null, folder: {}, courier: null })).toEqual({ filled: 2, places: 6 });
  });

  it("scheduling needs every stall, a driver and a courier, and at least one stall", () => {
    expect(scheduleDone({ stalls: [], driver: {}, courier: {} })).toBe(false);
    expect(scheduleDone({ stalls: [{ people: [1] }], driver: null, courier: {} })).toBe(false);
    expect(scheduleDone({ stalls: [{ people: [1] }], driver: {}, courier: {} })).toBe(true);
  });
});
