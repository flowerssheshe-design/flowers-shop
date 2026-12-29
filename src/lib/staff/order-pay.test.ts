import { describe, expect, it } from "vitest";
import { computeEarnings, computeEarningsByWeek, employeeForWeek, orderPayRate } from "@/lib/staff/payroll";
import { LINK_PAY_START_WEEK } from "@/lib/staff/marketing/link-pay";
import { buildPayContext, countHandled } from "@/lib/staff/pay-context";
import { computePayroll } from "@/lib/staff/owner/week-math";

// Pay per website order through a worker's own link: for every worker from
// LINK_PAY_START_WEEK on; before it, the order manager only (migration 060).

const cm = { id: "c1", full_name: "דנה", role: "customer_manager", roles: ["customer_manager"], pay_type: null, pay_rate: null, order_pay: 4 };

describe("pay per order through the employee's own link", () => {
  it("any worker, never an owner or someone inactive", () => {
    expect(orderPayRate(cm)).toBe(4);
    expect(orderPayRate({ ...cm, role: "worker", roles: [] })).toBe(4);
    expect(orderPayRate({ ...cm, roles: ["owner", "customer_manager"] })).toBe(0);
    expect(orderPayRate({ ...cm, is_active: false })).toBe(0);
    expect(orderPayRate({ ...cm, order_pay: null })).toBe(0);
  });

  it("is the amount times the orders through their link", () => {
    const e = computeEarnings({ ...cm, order_pay: 2.5 }, [], 0, 0, 1, 7);
    expect(e).toMatchObject({ amount: 17.5, orders: 7, fromOrders: 17.5 });
    // Free: 0 per order.
    expect(computeEarnings({ ...cm, order_pay: 0 }, [], 0, 0, 1, 7).amount).toBe(0);
  });

  it("counts only orders through a link that belongs to someone, by the week of its Friday", () => {
    const owners = new Map([["L1", "c1"]]);
    const m = countHandled(
      [
        { status: "completed", tracking_link_id: "L1", created_at: "2026-12-08T10:00:00Z" },
        { status: "completed", tracking_link_id: "L1", created_at: "2026-12-05T23:30:00Z" }, // Sunday 01:30 in Israel
        { status: "completed", tracking_link_id: "L1", created_at: "2026-12-08T10:00:00Z", for_friday: "2026-12-25" },
        { status: "completed", tracking_link_id: "L2", created_at: "2026-12-08T10:00:00Z" }, // a link of nobody
        { status: "completed", tracking_link_id: null, created_at: "2026-12-08T10:00:00Z" }, // no link
      ],
      owners,
    );
    expect(m.get("2026-12-06")?.get("c1")).toBe(2);
    expect(m.get("2026-12-20")?.get("c1")).toBe(1);
    expect(Array.from(m.values()).reduce((n, w) => n + w.size, 0)).toBe(2);
  });
  it("uses the amount that applied in each week (pay history)", () => {
    const ctx = buildPayContext(
      [
        { employee_id: "c1", effective_week: "2026-11-29", pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: 3 },
        { employee_id: "c1", effective_week: "2026-12-06", pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: 5 },
      ],
      [],
    );
    ctx.handled = new Map([
      ["2026-11-29", new Map([["c1", 10]])],
      ["2026-12-06", new Map([["c1", 2]])],
    ]);
    const month = computeEarningsByWeek(cm, [], 0, { weeks: ["2026-11-29", "2026-12-06"], ctx });
    expect(month).toMatchObject({ orders: 12, fromOrders: 40, amount: 40 });

    const lines = computePayroll([{ ...cm, is_active: true }], [], new Map(), undefined, undefined, ctx, "2026-12-06");
    expect(lines).toEqual([expect.objectContaining({ employee_id: "c1", amount: 10, orders: 2, fromOrders: 10 })]);
  });

  describe("for every worker, from the first week of the rule", () => {
    const seller = { ...cm, id: "s1", full_name: "נועה", role: "worker", roles: [], order_pay: 5, is_active: true };
    const LAST = "2026-12-20"; // the week before
    const ctx = () => {
      const c = buildPayContext([{ employee_id: "s1", effective_week: LAST, pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: 5 }], []);
      c.handled = new Map([
        [LAST, new Map([["s1", 4]])],
        [LINK_PAY_START_WEEK, new Map([["s1", 3]])],
      ]);
      return c;
    };

    it("earlier weeks stay as they were, with a pay history or without", () => {
      expect(orderPayRate(employeeForWeek(seller, undefined, LAST))).toBe(0);
      expect(orderPayRate(employeeForWeek(seller, ctx(), LAST))).toBe(0);
      expect(computePayroll([seller], [], new Map(), undefined, undefined, ctx(), LAST)).toEqual([]);
      // The order manager was paid then, and still is.
      expect(orderPayRate(employeeForWeek(cm, undefined, LAST))).toBe(4);
    });
    it("is paid also in a week without a shift", () => {
      expect(orderPayRate(employeeForWeek(seller, undefined, LINK_PAY_START_WEEK))).toBe(5);
      const lines = computePayroll([seller], [], new Map(), undefined, undefined, ctx(), LINK_PAY_START_WEEK);
      expect(lines).toEqual([expect.objectContaining({ employee_id: "s1", amount: 15, orders: 3, fromOrders: 15 })]);
      expect(computeEarningsByWeek(seller, [], 0, { weeks: [LAST, LINK_PAY_START_WEEK], ctx: ctx() }).amount).toBe(15);
    });
    it("an order for the worker's own phone doesn't count, from that week on", () => {
      const row = (over = {}) => ({ status: "completed", tracking_link_id: "L1", created_at: "2026-12-28T10:00:00Z", customer_phone: "+972-50-1234567", ...over });
      const rows = [row(), row({ customer_phone: "0520000000" }), row({ customer_phone: null }), row({ for_friday: "2026-12-25" })];
      const m = countHandled(rows, new Map([["L1", "s1"]]), new Map([["s1", "0501234567"]]));
      expect(m.get(LINK_PAY_START_WEEK)?.get("s1")).toBe(2);
      expect(m.get(LAST)?.get("s1")).toBe(1);
      expect(countHandled(rows, new Map([["L1", "s1"]])).get(LINK_PAY_START_WEEK)?.get("s1")).toBe(3);
    });
  });
});
