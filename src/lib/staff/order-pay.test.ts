import { describe, expect, it } from "vitest";
import { computeEarnings, computeEarningsByWeek, orderPayRate } from "@/lib/staff/payroll";
import { buildPayContext, countHandled } from "@/lib/staff/pay-context";
import { computePayroll } from "@/lib/staff/owner/week-math";

// Pay per website order for the customer manager (stock plan §9 row 4), an
// amount the owner sets per person (migration 060).

const cm = { id: "c1", full_name: "דנה", role: "customer_manager", roles: ["customer_manager"], pay_type: null, pay_rate: null, order_pay: 4 };

describe("pay per order through the employee's own link", () => {
  it("any employee can have it, never an owner or someone inactive", () => {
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
        { tracking_link_id: "L1", created_at: "2026-12-08T10:00:00Z" },
        { tracking_link_id: "L1", created_at: "2026-12-05T23:30:00Z" }, // Sunday 01:30 in Israel
        { tracking_link_id: "L1", created_at: "2026-12-08T10:00:00Z", for_friday: "2026-12-25" },
        { tracking_link_id: "L2", created_at: "2026-12-08T10:00:00Z" }, // a link of nobody
        { tracking_link_id: null, created_at: "2026-12-08T10:00:00Z" }, // no link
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
});
