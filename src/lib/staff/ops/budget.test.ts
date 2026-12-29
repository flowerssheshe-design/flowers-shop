import { describe, expect, it } from "vitest";
import { assignedForBudget, canReceiveBudget, checkAllocations, type BudgetCandidate } from "./budget";
import { checkOpsEmployeeInput, isOpsManageable } from "./team";
import { allocatedTotal, unallocated } from "@/lib/staff/payroll";
import { budgetRemainderLine, computePayroll } from "@/lib/staff/owner/week-math";
import { payrollSnapshots } from "@/lib/staff/owner/week-close";

const people: BudgetCandidate[] = [
  { id: "seller", role: "worker", work_types: ["stall_seller"], is_active: true },
  { id: "courier", role: "worker", work_types: ["courier"], is_active: true },
  { id: "runner", role: "worker", work_types: ["supply_runner"], is_active: true },
  { id: "ops", role: "ops_manager", work_types: [], is_active: true },
  { id: "owner", role: "owner", work_types: [], is_active: true },
  { id: "gone", role: "worker", work_types: ["stall_seller"], is_active: false },
];
const byId = new Map(people.map((p) => [p.id, p]));

describe("weekly budget split", () => {
  it("only stall sellers, couriers and the managers (owners too) can get a share", () => {
    expect(people.filter(canReceiveBudget).map((p) => p.id).sort()).toEqual(["courier", "ops", "owner", "seller"]);
  });

  it("accepts a split up to the budget, including the manager himself", () => {
    const r = checkAllocations(500, [
      { employee_id: "seller", amount: 200 },
      { employee_id: "courier", amount: 150 },
      { employee_id: "ops", amount: 150 },
    ], byId);
    expect(r).toEqual({ ok: true, total: 500 });
  });

  it("refuses going over the budget, a missing budget, people with no stall work and duplicates", () => {
    expect(checkAllocations(300, [{ employee_id: "seller", amount: 300.01 }], byId).ok).toBe(false);
    expect(checkAllocations(null, [{ employee_id: "seller", amount: 10 }], byId).ok).toBe(false);
    // An owner gets money only when staffed this week.
    expect(checkAllocations(500, [{ employee_id: "owner", amount: 10 }], byId, new Set(["seller"])).ok).toBe(false);
    expect(checkAllocations(500, [{ employee_id: "owner", amount: 10 }], byId, new Set(["owner"])).ok).toBe(true);
    expect(checkAllocations(500, [{ employee_id: "runner", amount: 10 }], byId).ok).toBe(false);
    expect(
      checkAllocations(500, [
        { employee_id: "seller", amount: 10 },
        { employee_id: "seller", amount: 10 },
      ], byId).ok,
    ).toBe(false);
  });

  it("counts the unsplit part as a cost line that is never snapshotted", () => {
    const budget = { amount: 500, allocations: new Map([["seller", 200]]) };
    expect(allocatedTotal(budget)).toBe(200);
    expect(unallocated(budget)).toBe(300);
    expect(budgetRemainderLine(budget)?.amount).toBe(300);

    const lines = computePayroll(
      [{ id: "seller", full_name: "מוכר", role: "worker", pay_type: null, pay_rate: null }],
      [],
      new Map(),
      undefined,
      budget,
    );
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(500);
    expect(payrollSnapshots("2026-11-01", lines).map((s) => s.employee_id)).toEqual(["seller"]);
  });
});

describe("shift manager and employees", () => {
  it("may manage stall sellers, couriers and supply runners", () => {
    expect(isOpsManageable({ role: "worker", work_types: ["stall_seller", "courier"] })).toBe(true);
    expect(isOpsManageable({ role: "worker", work_types: ["stall_seller", "supply_runner"] })).toBe(true);
    expect(isOpsManageable({ role: "ops_manager", work_types: [] })).toBe(false);
    expect(isOpsManageable({ role: "worker", work_types: [] })).toBe(false);
    // Whoever approves orders is the owners' to manage, also with stall work.
    expect(isOpsManageable({ role: "customer_manager", roles: ["customer_manager"], work_types: [] })).toBe(false);
    expect(isOpsManageable({ role: "customer_manager", roles: ["customer_manager"], work_types: ["stall_seller"] })).toBe(false);
    expect(isOpsManageable({ role: "marketing", roles: ["marketing"], work_types: ["stall_seller"] })).toBe(false);
    expect(isOpsManageable({ role: "worker", roles: ["customer_manager"], work_types: ["stall_seller"] })).toBe(false);
    expect(isOpsManageable({ role: "worker", roles: [], work_types: ["stall_seller"] })).toBe(true);
    expect(isOpsManageable({ role: "customer_manager", roles: ["customer_manager", "ops_manager"], work_types: [] })).toBe(false);
  });

  it("may not choose who approves orders, nor any other responsibility", () => {
    expect(checkOpsEmployeeInput({ roles: ["customer_manager"], work_types: [] })).toMatch(/אחראי ההזמנות/);
    expect(checkOpsEmployeeInput({ role: "customer_manager", work_types: ["stall_seller"] })).toMatch(/אחראי ההזמנות/);
    expect(checkOpsEmployeeInput({ roles: [], work_types: ["stall_seller"] })).toBeNull();
    expect(checkOpsEmployeeInput({ roles: ["ops_manager"], work_types: [] })).not.toBeNull();
    expect(checkOpsEmployeeInput({ roles: ["customer_manager", "owner"] })).not.toBeNull();
  });

  it("may not set roles, other work types or pay", () => {
    expect(checkOpsEmployeeInput({ role: "worker", work_types: ["courier"] })).toBeNull();
    expect(checkOpsEmployeeInput({ role: "owner" })).not.toBeNull();
    expect(checkOpsEmployeeInput({ work_types: ["supply_runner"] })).toBeNull();
    expect(checkOpsEmployeeInput({ work_types: ["supply_runner"], pay_type: "per_shift", pay_rate: 100 })).toBeNull();
    expect(checkOpsEmployeeInput({ work_types: ["stall_seller"], pay_type: "per_shift", pay_rate: 100 })).not.toBeNull();
    expect(checkOpsEmployeeInput({ work_types: [] })).not.toBeNull();
    expect(checkOpsEmployeeInput({ pay_type: "hourly", pay_rate: 40 })).not.toBeNull();
    expect(checkOpsEmployeeInput({ pay_type: null, pay_rate: null })).toBeNull();
  });
});

describe("multiple responsibilities", () => {
  it("stores the highest responsibility as the primary role", async () => {
    const { resolveRoles } = await import("./team");
    expect(resolveRoles({ roles: ["customer_manager", "ops_manager"] })).toEqual({ roles: ["ops_manager", "customer_manager"], role: "ops_manager" });
    // The old marketing responsibility is saved as the customer manager.
    expect(resolveRoles({ roles: ["marketing", "ops_manager"] })).toEqual({ roles: ["ops_manager", "customer_manager"], role: "ops_manager" });
    expect(resolveRoles({ roles: [] })).toEqual({ roles: [], role: "worker" });
    expect(resolveRoles({ role: "owner" })).toEqual({ roles: ["owner"], role: "owner" });
    expect(resolveRoles({}, { role: "marketing", roles: null })).toEqual({ roles: ["customer_manager"], role: "customer_manager" });
  });

  it("a marketing lead with stall work can be scheduled and paid from the budget", async () => {
    const { canWorkShift } = await import("./schedule");
    const m = { id: "m", role: "marketing" as const, work_types: ["stall_seller"], is_active: true };
    expect(canWorkShift(m, "stall")).toBe(true);
    expect(canWorkShift(m, "courier")).toBe(false);
    expect(canReceiveBudget(m)).toBe(true);
  });
});

describe("budget goes only to staffed people", () => {
  it("counts stall/courier shifts and the week courier as staffed", () => {
    const set = assignedForBudget({
      shifts: [
        { employee_id: "seller", shift_type: "stall" },
        { employee_id: "runner", shift_type: "supply" },
      ],
      courierId: "courier",
    });
    expect(Array.from(set).sort()).toEqual(["courier", "seller"]);
  });

  it("refuses money for someone not staffed this week, but allows zero", () => {
    const staffed = new Set(["seller"]);
    expect(checkAllocations(500, [{ employee_id: "seller", amount: 100 }], byId, staffed).ok).toBe(true);
    expect(checkAllocations(500, [{ employee_id: "ops", amount: 100 }], byId, staffed).ok).toBe(false);
    expect(checkAllocations(500, [{ employee_id: "ops", amount: 0 }], byId, staffed).ok).toBe(true);
  });
});
