import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { opsFetch } from "@/lib/staff/ops/client";
import { normalizeOrder } from "@/lib/staff/ops/orders";
import { parsePayDefaults } from "@/lib/staff/pay-defaults";
import { buildPayContext } from "@/lib/staff/pay-context";
import { buildWeekPlan, type PlanEmployee, type WeekPlanState } from "@/lib/staff/owner/week-plan";
import type { WeekPlan, WeekPlanSave } from "@/lib/staff/owner/week-plan-types";
import type { Asker } from "@/lib/staff/work/friday-requests";
import { ToHandle, type OrdersLite, type Todo } from "./ToHandle";

const toast = vi.fn();
vi.mock("@/lib/staff/ops/client", () => ({ opsFetch: vi.fn() }));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast }) }));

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

let db: WeekPlanState;
const reload = vi.fn().mockResolvedValue(undefined);
const applications = { data: { applications: [] }, setData: vi.fn(), error: null, loading: false, reload } as unknown as React.ComponentProps<typeof ToHandle>["applications"];

function Page({ orders = [], people = [], todos }: { orders?: OrdersLite["orders"]; people?: Asker[]; todos?: Todo[] }) {
  const [plan, setPlan] = React.useState<WeekPlan>(() => buildWeekPlan(db));
  const lite = React.useMemo<OrdersLite>(() => ({ weekStart: "2026-12-27", orders, stalls: [{ id: "s", name: "דוכן מרכז" }] }), [orders]);
  return (
    <ToHandle orders={lite} reloadOrders={reload} plan={plan} onPlan={setPlan} requests={{ ready: true, friday: FRIDAY, people }} reloadRequests={reload} applications={applications} todos={todos} />
  );
}

let puts: WeekPlanSave[];
beforeEach(() => {
  vi.mocked(opsFetch)
    .mockReset()
    .mockResolvedValue({} as never);
  reload.mockClear();
  toast.mockClear();
  puts = [];
  db = {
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
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const save = JSON.parse(String(init.body)) as WeekPlanSave;
      puts.push(save);
      const row = save.slots.find((x) => x.key.includes("s1"))!;
      db = {
        ...db,
        shifts: row.employeeId
          ? [{ id: row.key.split(":")[2], employee_id: row.employeeId, stall_id: "s1", work_date: FRIDAY, start_time: "09:00:00", end_time: "14:00:00", shift_type: "stall" }]
          : [],
      };
      return new Response(JSON.stringify(buildWeekPlan(db)));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("לטפל", () => {
  it("nothing to do: nothing shown", () => {
    const { container } = render(<Page orders={[order("x1", { status: "approved" })]} people={[asker("a", { declined: true })]} />);
    expect(container.textContent).toBe("");
  });

  it("one kind is open by itself; with several each is one line with how many", () => {
    const { unmount } = render(<Page orders={[order("a1")]} />);
    expect(screen.getByText("לקוח a1")).toBeTruthy();
    unmount();
    render(<Page orders={[order("a1"), order("a2")]} people={[asker("a")]} todos={[{ key: "pay", title: "להעביר שכר", href: "/staff/payroll", end: "₪300" }]} />);
    expect(screen.queryByText("לקוח a1")).toBeNull();
    expect(screen.getByRole("button", { name: /הזמנות לאישור\s*2/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /רוצים לעבוד בשישי\s*1/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /להעביר שכר/ }).getAttribute("href")).toBe("/staff/payroll");
  });

  it("a hundred orders show ten and one button", () => {
    render(<Page orders={Array.from({ length: 100 }, (_, i) => order(`m${i}1`))} />);
    expect(screen.getAllByRole("button", { name: /^אשר/ })).toHaveLength(10);
    expect(screen.getByRole("button", { name: "עוד 90" })).toBeTruthy();
  });

  it("one tap approves and the row goes; ביטול brings it back", async () => {
    const orders = [order("b1"), order("b2")];
    render(<Page orders={orders} />);
    fireEvent.click(screen.getAllByRole("button", { name: /^אשר/ })[0]);
    await screen.findByText("אושר ✓ · לקוח b1");
    expect(screen.queryByText("לקוח b1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    await screen.findByText("לקוח b1");
    expect(vi.mocked(opsFetch).mock.calls.map((c) => (c[1]!.body as { action: string }).action)).toEqual(["approve", "unapprove"]);
  });

  it("a failed approval says why, keeps the row and loads again", async () => {
    vi.mocked(opsFetch).mockRejectedValue(new Error("אזל"));
    const orders = [order("c1")];
    render(<Page orders={orders} />);
    fireEvent.click(screen.getByRole("button", { name: /^אשר/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "אזל", variant: "error" }));
    expect(reload).toHaveBeenCalled();
    expect(screen.getByText("לקוח c1")).toBeTruthy();
  });

  it("refunds owed", () => {
    render(<Page orders={[order("d1", { status: "cancelled", refund_due: 90 })]} />);
    expect(screen.getByRole("button", { name: /להחזיר כסף ללקוחות\s*₪90/ })).toBeTruthy();
    expect(screen.getByText("לקוח d1")).toBeTruthy();
  });

  it("לשבץ puts them in the missing place, they leave the line, and ביטול brings both back", async () => {
    render(<Page people={[asker("a"), asker("b")]} />);
    fireEvent.click(screen.getByRole("button", { name: /^לשבץ את עובד a: .*פינתי/ }));
    await screen.findByText(/עובד a ✓/);
    expect(puts[0].slots).toEqual([expect.objectContaining({ employeeId: "a" })]);
    expect(screen.queryByRole("button", { name: /^לשבץ את עובד a/ })).toBeNull();
    // The next one is offered the stall that is still empty.
    expect(screen.getByRole("button", { name: /^לשבץ את עובד b: .*צפון/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    await screen.findByRole("button", { name: /^לשבץ את עובד a/ });
    expect(db.shifts).toEqual([]);
  });

  it("הפעם לא takes them off, and a failure brings them back", async () => {
    render(<Page people={[asker("a"), asker("b")]} />);
    fireEvent.click(screen.getByRole("button", { name: "הפעם לא: עובד a" }));
    await screen.findByText("הפעם לא · עובד a");
    expect(vi.mocked(opsFetch).mock.calls[0][1]!.body).toEqual({ friday: FRIDAY, employee_id: "a", declined: true });
    vi.mocked(opsFetch).mockRejectedValue(new Error("תקלה"));
    fireEvent.click(screen.getByRole("button", { name: "הפעם לא: עובד b" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(screen.getByText("עובד b")).toBeTruthy();
  });
});
