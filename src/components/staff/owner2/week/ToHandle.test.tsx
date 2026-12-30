import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { normalizeOrder } from "@/lib/staff/ops/orders";
import { parsePayDefaults } from "@/lib/staff/pay-defaults";
import { buildPayContext } from "@/lib/staff/pay-context";
import { buildWeekPlan, type PlanEmployee, type WeekPlanState } from "@/lib/staff/owner/week-plan";
import type { Asker } from "@/lib/staff/work/friday-requests";
import { ToHandle, type OrdersLite, type Todo } from "./ToHandle";

const FRIDAY = "2027-01-01";
const order = (id: string, over: Record<string, unknown> = {}) =>
  normalizeOrder(
    {
      id,
      status: "pending_payment",
      created_at: `2026-12-27T0${id.slice(-1)}:00:00Z`,
      customer_name: `לקוח ${id}`,
      items: [{ productId: "p", title: "חמניות", qty: 2, price: 60 }],
      total_amount: 120,
      payment_method: "bit",
      pickup_stall_id: "s",
      ...over,
    },
    new Map(),
  );
const asker = (id: string, over: Partial<Asker> = {}): Asker => ({ id, name: `עובד ${id}`, phone: "0501234567", jobs: ["stall_seller"], declined: false, placements: [], ...over });
const employee = (id: string): PlanEmployee => ({
  id,
  full_name: `עובד ${id}`,
  role: "worker",
  roles: [],
  work_types: ["stall_seller"],
  pay_type: null,
  pay_rate: null,
  is_active: true,
  deleted_at: null,
});

const db = (over: Partial<WeekPlanState> = {}): WeekPlanState => ({
  weekStart: "2026-12-27",
  currentWeekStart: "2026-12-27",
  closed: false,
  employees: [employee("a"), employee("b")],
  stalls: [
    { id: "s1", name: "פינתי", is_active: true },
    { id: "s2", name: "צפון", is_active: true },
  ],
  shifts: [],
  courierId: null,
  budget: null,
  allocations: new Map(),
  parts: {},
  defaults: parsePayDefaults({ seller: { pay_type: "hourly", pay_rate: 50 } }),
  ctx: buildPayContext([], []),
  exclusions: new Set(),
  ...over,
});

function show({ orders = [], people = [], joining = 0, todos, state = db() }: { orders?: OrdersLite["orders"]; people?: Asker[]; joining?: number; todos?: Todo[]; state?: WeekPlanState }) {
  return render(<ToHandle orders={{ orders }} plan={buildWeekPlan(state)} requests={{ ready: true, friday: FRIDAY, people }} joining={joining} todos={todos} />);
}
const row = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");

afterEach(cleanup);

describe("לטפל", () => {
  it("nothing to do: nothing shown", () => {
    const { container } = show({ orders: [order("x1", { status: "approved" })], people: [asker("a", { declined: true })] });
    expect(container.textContent).toBe("");
  });

  it("each kind is one line with how many, and leads to its page at the right place", () => {
    show({
      orders: [order("a1"), order("a2"), order("d1", { status: "cancelled", refund_due: 90 })],
      people: [asker("a")],
      joining: 3,
      todos: [{ key: "pay", title: "להעביר שכר", href: "/staff/payroll?show=pay", end: "₪300" }],
    });
    expect(row(/הזמנות לאישור\s*2/)).toBe("/staff/orders?show=pending");
    expect(row(/רוצים לעבוד בשישי\s*1/)).toBe("/staff/payroll?show=askers");
    expect(row(/רוצים להצטרף לצוות\s*3/)).toBe("/staff/team");
    expect(row(/להחזיר כסף ללקוחות\s*₪90/)).toBe("/staff/orders?show=refund");
    expect(row(/להעביר שכר/)).toBe("/staff/payroll?show=pay");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("whoever got a place on Friday no longer counts", () => {
    const placed = { id: "sh", employee_id: "a", stall_id: "s1", work_date: FRIDAY, start_time: "09:00:00", end_time: "14:00:00", shift_type: "stall" };
    show({ people: [asker("a"), asker("b")], state: db({ shifts: [placed] as WeekPlanState["shifts"] }) });
    expect(screen.getByRole("link", { name: /רוצים לעבוד בשישי\s*1/ })).toBeTruthy();
  });
});
