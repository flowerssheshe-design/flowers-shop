import { describe, expect, it } from "vitest";
import { stallFridayStock, stallFridayTitle } from "@/lib/staff/ops/stall-plan-view";

const rose = { id: "rose", title: "ורד", stallFree: { a: 1, b: 0 }, planned: { a: 14, b: 13 }, pickups: { a: 2 } };
const lily = { id: "lily", title: "ליליה", stallFree: {}, planned: { a: 0, b: 0 }, pickups: {} };

describe("the stalls page: what each stall gets for Friday", () => {
  it("before the driver's drop: the split from what was ordered, orders included", () => {
    const d = { lockedAt: null, mode: "count", products: [rose, lily] };
    expect(stallFridayStock(d, "a")).toEqual([{ product_id: "rose", title: "ורד", qty: 16, orders: 2 }]);
    expect(stallFridayStock(d, "b")).toEqual([{ product_id: "rose", title: "ורד", qty: 13, orders: 0 }]);
    expect(stallFridayTitle(d)).toBe("לשישי · לפי החלוקה");
    expect(stallFridayTitle({ ...d, mode: "percent" })).toBe("לשישי · הצעת חלוקה");
  });

  it("after the drop: the stall's real stock", () => {
    const d = { lockedAt: "2026-12-11T07:00:00Z", products: [rose] };
    expect(stallFridayStock(d, "a")).toEqual([{ product_id: "rose", title: "ורד", qty: 3, orders: 2 }]);
    expect(stallFridayStock(d, "b")).toEqual([]);
    expect(stallFridayTitle(d)).toBe("בדוכן (אחרי הפריקה)");
  });
});
