import { describe, expect, it } from "vitest";
import { actionsFor, canApplyAction, filterOrders, normalizeOrder, orderHoldsStock, planStockChange, refundDueFor, refundsOwed, summarizeOrders, swapItems, waitingOrders } from "./orders";
import { resolveWeek } from "./week-range";

describe("order actions", () => {
  it("allows only sensible transitions", () => {
    expect(actionsFor("pending_payment")).toEqual(["approve", "complete", "cancel"]);
    expect(actionsFor("approved")).toEqual(["unapprove", "complete", "cancel"]);
    expect(canApplyAction("unapprove", "pending_payment")).toBe(false);
    expect(actionsFor("completed")).toEqual(["cancel"]);
    expect(actionsFor("cancelled")).toEqual([]);
    expect(actionsFor("archived")).toEqual([]);
    expect(canApplyAction("approve", "approved")).toBe(false);
  });

  it("without the right to approve: no approve, no undo, and no completing an unpaid order", () => {
    expect(actionsFor("pending_payment", false)).toEqual(["cancel"]);
    expect(actionsFor("approved", false)).toEqual(["complete", "cancel"]);
  });
});

describe("what the owner's home shows", () => {
  const o = (row: Record<string, unknown>) => normalizeOrder(row, new Map());

  it("waiting orders of this week and later Fridays, the longest wait first, each once", () => {
    const late = o({ id: "late", status: "pending_payment", created_at: "2026-12-27T08:00:00Z" });
    const early = o({ id: "early", status: "pending_payment", created_at: "2026-12-26T08:00:00Z" });
    const ok = o({ id: "ok", status: "approved", created_at: "2026-12-25T08:00:00Z" });
    expect(waitingOrders({ orders: [late, ok], upcoming: [early, late] }).map((x) => x.id)).toEqual(["early", "late"]);
  });

  it("refunds: only what was not sent back yet", () => {
    const orders = [
      o({ id: "a", status: "cancelled", refund_due: 120 }),
      o({ id: "b", status: "cancelled", refund_due: "80.5" }),
      o({ id: "c", status: "cancelled", refund_due: 50, refunded_at: "2026-12-27T08:00:00Z" }),
      o({ id: "d", status: "cancelled" }),
    ];
    expect(refundsOwed({ orders }).map((x) => [x.id, x.refund_due])).toEqual([["a", 120], ["b", 80.5]]);
    expect(refundsOwed({ orders: [] })).toEqual([]);
  });
});

describe("stock plan (mirrors admin PATCH)", () => {
  const p = (o: Partial<Parameters<typeof planStockChange>[0]>) =>
    planStockChange({ oldStatus: "pending_payment", newStatus: "approved", wasDeducted: false, isRealtime: true, itemCount: 2, ...o });

  it("deducts on approve/complete in realtime mode only", () => {
    expect(p({})).toEqual({ deduct: true, restore: false });
    expect(p({ newStatus: "completed" })).toEqual({ deduct: true, restore: false });
    expect(p({ isRealtime: false })).toEqual({ deduct: false, restore: false });
  });

  it("never deducts twice", () => {
    expect(p({ oldStatus: "approved", newStatus: "completed", wasDeducted: true })).toEqual({ deduct: false, restore: false });
  });

  it("restores on cancel only when stock was deducted", () => {
    expect(p({ oldStatus: "approved", newStatus: "cancelled", wasDeducted: true })).toEqual({ deduct: false, restore: true });
    expect(p({ oldStatus: "approved", newStatus: "cancelled", wasDeducted: false })).toEqual({ deduct: false, restore: false });
    expect(p({ oldStatus: "cancelled", newStatus: "cancelled", wasDeducted: true })).toEqual({ deduct: false, restore: false });
  });

  it("does nothing for empty orders", () => {
    expect(p({ itemCount: 0 })).toEqual({ deduct: false, restore: false });
  });
});

describe("normalise, summarise, filter", () => {
  const rows = [
    { id: "1", status: "pending_payment", order_type: "preorder", customer_name: "יוסי כהן", customer_phone: "050-111-2222", delivery_type: "delivery", items: [{ productId: "p", title: "זר", qty: 2, price: 50 }] },
    { id: "2", status: "approved", order_type: "live", customer_name: "רות", customer_phone: "0523334444", delivery_type: "delivery", fulfillment_type: "pickup", items: [] },
    { id: "3", status: "completed", order_type: "stall", customer_name: "לקוח דוכן", customer_phone: "", delivery_type: "pickup", approved_by: "e1", items: "bad" },
    { id: "4", status: "approved", order_type: "weird", customer_name: "אבי", customer_phone: "0541112222", delivery_type: "pickup", items: null },
  ];
  const names = new Map([["e1", "דנה"]]);
  const orders = rows.map((r) => normalizeOrder(r, names));

  it("normalises odd rows", () => {
    expect(orders[0].items).toHaveLength(1);
    expect(orders[2].items).toEqual([]);
    expect(orders[2].approved_by_name).toBe("דנה");
    expect(orders[3].order_type).toBe("preorder");
  });

  it("summarises per status, type and fulfillment (fulfillment_type wins)", () => {
    const s = summarizeOrders(orders);
    expect(s.total).toBe(4);
    expect(s.byStatus).toEqual({ pending_payment: 1, approved: 2, completed: 1 });
    expect(s.byType).toEqual({ preorder: 2, live: 1, stall: 1 });
    expect(s.delivery).toBe(1);
    expect(s.pickup).toBe(3);
  });

  it("filters by status, type, fulfillment and search", () => {
    const all = { status: "all", type: "all", fulfillment: "all", query: "" };
    expect(filterOrders(orders, { ...all, status: "approved" }).map((o) => o.id)).toEqual(["2", "4"]);
    const owed = { ...orders[0], refund_due: 50, refunded_at: null };
    const back = { ...orders[1], refund_due: 50, refunded_at: "2026-12-01T10:00:00Z" };
    expect(filterOrders([owed, back], { ...all, status: "refund" })).toEqual([owed]);
    expect(filterOrders(orders, { ...all, type: "stall" }).map((o) => o.id)).toEqual(["3"]);
    expect(filterOrders(orders, { ...all, fulfillment: "delivery" }).map((o) => o.id)).toEqual(["1"]);
    expect(filterOrders(orders, { ...all, query: "רות" }).map((o) => o.id)).toEqual(["2"]);
    expect(filterOrders(orders, { ...all, query: "0501112222" }).map((o) => o.id)).toEqual(["1"]);
    expect(filterOrders(orders, { ...all, query: "1112222" }).map((o) => o.id)).toEqual(["1", "4"]);
  });
});

describe("week param", () => {
  const settings = { supplier_order_day: 2, supplier_order_time: "12:00", week_close_day: 6, week_close_time: "21:00" };
  const now = new Date("2026-11-03T08:00:00Z"); // Tuesday

  it("defaults to the current week", () => {
    const w = resolveWeek(null, settings, now);
    expect(w.weekStart).toBe("2026-11-01");
    expect(w.weekEnd).toBe("2026-11-07");
    expect(w.isCurrentWeek).toBe(true);
  });

  it("any date in a week resolves to its Sunday; bad input falls back", () => {
    expect(resolveWeek("2026-10-29", settings, now).weekStart).toBe("2026-10-25");
    expect(resolveWeek("2026-10-29", settings, now).isCurrentWeek).toBe(false);
    expect(resolveWeek("2026-02-31", settings, now).weekStart).toBe("2026-11-01");
    expect(resolveWeek("junk", settings, now).weekStart).toBe("2026-11-01");
  });

  it("order window runs from last week's close to this week's close", () => {
    const w = resolveWeek("2026-11-01", settings, now);
    // Saturday 2026-10-31 21:00 Israel (UTC+2) → 19:00Z
    expect(w.from.toISOString()).toBe("2026-10-31T19:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-11-07T19:00:00.000Z");
  });
});

describe("missing bouquet: swap and refund", () => {
  const items = [
    { productId: "sun", title: "חמניות", qty: 2, price: 80 },
    { productId: "rose", title: "ורדים", qty: 1, price: 100 },
  ];

  it("swaps only the missing bouquet, same qty and price", () => {
    expect(swapItems(items, "sun", { id: "tulip", title: "צבעונים" })).toEqual([
      { productId: "tulip", title: "צבעונים", qty: 2, price: 80 },
      items[1],
    ]);
  });

  it("a paid Bit / PayBox order gets a refund; cash or unpaid does not", () => {
    expect(refundDueFor({ status: "approved", payment_method: "bit", total_amount: 260 })).toBe(260);
    expect(refundDueFor({ status: "completed", payment_method: "paybox", total_amount: 99.5 })).toBe(99.5);
    expect(refundDueFor({ status: "pending_payment", payment_method: "bit", total_amount: 260 })).toBeNull();
    expect(refundDueFor({ status: "approved", payment_method: "cash", total_amount: 260 })).toBeNull();
  });

  it("a pre-order holds stock once the supplier order went out", () => {
    expect(orderHoldsStock({ inventory_deducted: false, order_type: "preorder" }, true)).toBe(true);
    expect(orderHoldsStock({ inventory_deducted: false, order_type: "preorder" }, false)).toBe(false);
    expect(orderHoldsStock({ inventory_deducted: true, order_type: "live" }, false)).toBe(true);
    expect(orderHoldsStock({ inventory_deducted: false, order_type: "live" }, true)).toBe(false);
  });
});
