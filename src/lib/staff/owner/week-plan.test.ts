import { describe, expect, it } from "vitest";
import { buildPayContext } from "@/lib/staff/pay-context";
import { parsePayDefaults } from "@/lib/staff/pay-defaults";
import { applyPayExclusions, exclusionKey } from "./payments";
import { computePayroll, sumPayroll } from "./week-math";
import {
  buildWeekPlan,
  kindsOf,
  parseParts,
  planWeekSave,
  runWeekSave,
  sellerAmount,
  splitSaved,
  type PlanEmployee,
  type PlanShift,
  type WeekPlanState,
  type WeekPlanStep,
} from "./week-plan";
import type { WeekPlanSave, WeekPlanSaveRow } from "./week-plan-types";
import { afterSave, costSlices, editsBack, pickPerson, takeActual, toSave, viewPlan, weekPlanTotal, type PlanEdits } from "./week-plan-view";

const WEEK = "2026-12-27";
const FRI = "2027-01-01";
const THU = "2026-12-31";

const person = (id: string, over: Partial<PlanEmployee> = {}): PlanEmployee => ({
  id,
  full_name: id.toUpperCase(),
  role: "worker",
  roles: [],
  work_types: ["stall_seller"],
  pay_type: null,
  pay_rate: null,
  is_active: true,
  deleted_at: null,
  ...over,
});
const shift = (id: string, employee_id: string, stall_id: string | null = "s1", over: Partial<PlanShift> = {}): PlanShift => ({
  id,
  employee_id,
  stall_id,
  work_date: FRI,
  start_time: "09:00:00",
  end_time: "14:00:00",
  shift_type: "stall",
  ...over,
});
const HOURLY = parsePayDefaults({ seller: { pay_type: "hourly", pay_rate: 50 }, courier: 150 });

const state = (over: Partial<WeekPlanState> = {}): WeekPlanState => ({
  weekStart: WEEK,
  currentWeekStart: WEEK,
  closed: false,
  employees: [
    person("a"),
    person("b"),
    person("c", { work_types: ["stall_seller", "courier"] }),
    person("d", { work_types: ["supply_runner"], pay_type: "per_shift", pay_rate: 350 }),
    person("m", { role: "ops_manager", roles: ["ops_manager"], work_types: [], responsibility_pay: 200 }),
    person("o", { role: "owner", roles: ["owner"], work_types: ["stall_seller"], responsibility_pay: 999 }),
    person("x", { is_active: false }),
  ],
  stalls: [
    { id: "s1", name: "פינתי", is_active: true },
    { id: "s2", name: "כיכר", is_active: true },
    { id: "s3", name: "ישן", is_active: false },
  ],
  shifts: [],
  courierId: null,
  budget: null,
  allocations: new Map(),
  parts: {},
  defaults: HOURLY,
  ctx: buildPayContext([], []),
  exclusions: new Set(),
  ...over,
});

type Changes = Record<string, Partial<WeekPlanSaveRow>>;
/** The real key of "stall:<id>:<n>" (one after the last = another seller), "supply", "fold" or "courier". */
function keyOf(s: WeekPlanState, name: string): string {
  const [kind, stall, n = "0"] = name.split(":");
  if (kind === "courier") return name;
  const all = buildWeekPlan(s).slots.filter((x) => x.kind === kind && (kind !== "stall" || x.stallId === stall));
  return all[Number(n)]?.key ?? (/^\d+$/.test(n) && /^s\d$/.test(stall ?? "") ? `stall:${stall}:extra${n}` : name);
}

/** What the screen sends for these changes: each row with what was shown. */
function form(s: WeekPlanState, changes: Changes = {}): WeekPlanSave {
  const shown = buildWeekPlan(s).slots;
  const slots = Object.entries(changes).map(([name, c]): WeekPlanSaveRow => {
    const key = keyOf(s, name);
    const x = shown.find((y) => y.key === key) ?? { employeeId: null, start: "09:00", end: "14:00", amount: 0 };
    const base = { employeeId: x.employeeId, start: x.start, end: x.end, amount: x.employeeId ? x.amount : null };
    return { key, ...base, amount: "employeeId" in c ? null : base.amount, base, ...c };
  });
  return { week: s.weekStart, slots };
}

function stepsOf(s: WeekPlanState, save: WeekPlanSave): WeekPlanStep[] {
  const r = planWeekSave(s, save);
  if (!r.ok) throw new Error(r.error);
  return r.steps;
}
const errorOf = (s: WeekPlanState, save: WeekPlanSave) => {
  const r = planWeekSave(s, save);
  if (!r.ok) return r;
  return r.rejected.length ? { status: null, error: r.rejected.map((x) => x.error).join(". ") } : null;
};

/** What the database would hold after a step. */
function run(s: WeekPlanState, step: WeekPlanStep): WeekPlanState {
  const allocations = new Map(s.allocations);
  switch (step.type) {
    case "dropAllocations":
      step.employeeIds.forEach((id) => allocations.delete(id));
      return { ...s, allocations };
    case "saveAllocations":
      step.rows.forEach((r) => allocations.set(r.employee_id, r.amount));
      return { ...s, allocations };
    case "updateShift":
      return { ...s, shifts: s.shifts.map((x) => (x.id === step.id ? { ...x, employee_id: step.employee_id, start_time: step.start_time, end_time: step.end_time } : x)) };
    case "insertShifts":
      return { ...s, shifts: [...s.shifts, ...step.rows] };
    case "deleteShifts":
      return { ...s, shifts: s.shifts.filter((x) => !step.ids.includes(x.id)) };
    case "setCourier":
      return { ...s, courierId: step.employeeId };
    case "clearCourier":
      return { ...s, courierId: null };
    case "saveParts":
      return { ...s, parts: parseParts(JSON.parse(JSON.stringify(step.parts))) };
    case "setBudget":
      return { ...s, budget: step.amount };
  }
}
const runAll = (s: WeekPlanState, steps: WeekPlanStep[]) => steps.reduce(run, s);
const given = (s: WeekPlanState) => Array.from(s.allocations.values()).reduce((a, b) => a + b, 0);
const money = (s: WeekPlanState) => Object.fromEntries(Array.from(s.allocations).sort());
/** The state without ids, for comparing two ways to the same week. */
const shape = (s: WeekPlanState) => ({
  money: money(s),
  budget: s.budget,
  courier: s.courierId,
  shifts: s.shifts.map((x) => [x.work_date, x.shift_type, x.stall_id, x.employee_id, x.start_time.slice(0, 5), x.end_time.slice(0, 5)].join("|")).sort(),
});

describe("seller amounts", () => {
  it("hourly, rounded to 2 decimals", () => {
    expect(sellerAmount(HOURLY, "a", "09:00", "14:00")).toBe(250);
    expect(sellerAmount(parsePayDefaults({ seller: { pay_type: "hourly", pay_rate: 47.35 } }), "a", "09:00", "13:20")).toBe(205.18);
  });
  it("per shift: the rate, whatever the hours", () => {
    expect(sellerAmount(parsePayDefaults({ seller: { pay_type: "per_shift", pay_rate: 300 } }), "a", "09:00", "11:00")).toBe(300);
  });
  it("own pay wins, 0 counts; no pay set = null", () => {
    const d = parsePayDefaults({ seller: { pay_type: "hourly", pay_rate: 50 }, seller_own: { a: { pay_type: "per_shift", pay_rate: 400 }, b: { pay_type: "hourly", pay_rate: 0 } } });
    expect(sellerAmount(d, "a", "09:00", "14:00")).toBe(400);
    expect(sellerAmount(d, "b", "09:00", "14:00")).toBe(0);
    expect(sellerAmount(parsePayDefaults(null), "a", "09:00", "14:00")).toBeNull();
  });
});

describe("splitSaved", () => {
  it("known pay first, the rest to the typed slot", () => expect(splitSaved(450, [250, null])).toEqual([250, 200]));
  it("a total that doesn't fit is divided by the known pay", () => {
    expect(splitSaved(300, [100, 200])).toEqual([100, 200]);
    expect(splitSaved(150, [100, 200])).toEqual([50, 100]);
    expect(splitSaved(100, [250, null])).toEqual([100, 0]);
  });
  it("always sums exactly", () => {
    for (const parts of [splitSaved(100, [null, null, null]), splitSaved(100, [1, 1, 1]), splitSaved(0.01, [3, 5]), splitSaved(99.99, [0, 0])]) {
      expect(Math.round(parts.reduce((a, b) => a + b, 0) * 100)).toBe(parts.length === 3 ? 10000 : parts[0] + parts[1] < 1 ? 1 : 9999);
      expect(parts.every((p) => p >= 0)).toBe(true);
    }
  });
});

describe("buildWeekPlan", () => {
  it("empty week: a slot per active stall with the default hours", () => {
    const p = buildWeekPlan(state());
    expect(p).toMatchObject({ weekStart: WEEK, weekEnd: "2027-01-02", friday: FRI, isCurrentWeek: true, closed: false, elsewhere: 0 });
    expect(p.slots.map((x) => [x.key.replace(/:[^:]{36}$/, ""), x.start, x.end, x.employeeId, x.amount])).toEqual([
      ["stall:s1", "09:00", "14:00", null, 0],
      ["stall:s2", "09:00", "14:00", null, 0],
      ["supply", "07:00", "09:00", null, 0],
      ["fold", "14:00", "16:00", null, 0],
      ["courier", null, null, null, 0],
    ]);
  });
  it("a second seller in a stall gets their own slot, in a stable order", () => {
    const s = state({ shifts: [shift("2", "b", "s1", { start_time: "11:00:00" }), shift("1", "a")] });
    const keys = (x: WeekPlanState) => buildWeekPlan(x).slots.slice(0, 2).map((y) => [y.key, y.employeeId, y.start]);
    expect(keys(s)).toEqual([["stall:s1:1", "a", "09:00"], ["stall:s1:2", "b", "11:00"]]);
    expect(keys({ ...s, shifts: [...s.shifts].reverse() })).toEqual(keys(s));
    // Also after the first one is moved to a later hour.
    const later = runAll(s, stepsOf(s, form(s, { "stall:s1:0": { start: "12:00" } })));
    expect(keys(later)).toEqual([["stall:s1:1", "a", "12:00"], ["stall:s1:2", "b", "11:00"]]);
  });
  it("other days are not slots", () => {
    expect(buildWeekPlan(state({ shifts: [shift("1", "a", "s1", { work_date: THU })] })).slots[0].employeeId).toBeNull();
  });
  it("saved budget money per slot, split for two slots; the rest is elsewhere", () => {
    const s = state({ shifts: [shift("1", "c")], courierId: "c", allocations: new Map([["c", 420], ["b", 70]]), budget: 490 });
    const p = buildWeekPlan(s);
    expect(p.slots.find((x) => x.key === "stall:s1:1")!.amount).toBe(250);
    expect(p.slots.find((x) => x.key === "courier")!.amount).toBe(170);
    expect(p.elsewhere).toBe(70);
  });
  it("pickup and folding by the person's own pay, like the payroll", () => {
    const pick = shift("1", "d", null, { shift_type: "supply", start_time: "07:00:00", end_time: "09:00:00" });
    const fold = shift("2", "d", null, { shift_type: "fold", start_time: "14:00:00", end_time: "16:00:00" });
    const amounts = (e: Partial<PlanEmployee>) => {
      const s = state({ shifts: [pick, fold], employees: [person("d", { work_types: ["supply_runner"], pay_type: "per_shift", pay_rate: 350, ...e })] });
      const p = buildWeekPlan(s);
      const got = p.slots.filter((x) => x.kind === "supply" || x.kind === "fold").map((x) => x.amount);
      expect(got[0] + got[1]).toBe(sumPayroll(computePayroll(s.employees, s.shifts, new Map(), undefined, undefined, s.ctx, WEEK)));
      return [...got, p.people[0].supply, p.people[0].fold];
    };
    expect(amounts({})).toEqual([350, 350, { type: "per_shift", rate: 350 }, { type: "per_shift", rate: 350 }]);
    expect(amounts({ fold_pay_type: "hourly", fold_pay_rate: 40 })).toEqual([350, 80, { type: "per_shift", rate: 350 }, { type: "hourly", rate: 40 }]);
    expect(amounts({ role: "owner", roles: ["owner"] })).toEqual([0, 0, null, null]);
    expect(amounts({ pay_rate: null })).toEqual([0, 0, null, null]);
  });
  it("uses the pay of that week (history)", () => {
    const ctx = buildPayContext([{ employee_id: "d", effective_week: "2026-12-06", pay_type: "per_shift", pay_rate: 300, responsibility_pay: null }], []);
    const s = state({ ctx, shifts: [shift("1", "d", null, { shift_type: "supply" })] });
    expect(buildWeekPlan(s).slots.find((x) => x.kind === "supply")!.amount).toBe(300);
  });
  it("fixed pay: managers, not owners, not when skipped this week", () => {
    expect(buildWeekPlan(state()).fixed).toEqual([{ id: "m", name: "M", label: "מנהל תפעול", amount: 200 }]);
    expect(buildWeekPlan(state({ exclusions: new Set([exclusionKey(WEEK, "m", "responsibility")]) })).fixed).toEqual([]);
  });
  it("people: active only, with what they can do", () => {
    const p = buildWeekPlan(state());
    expect(p.people.map((x) => [x.id, x.kinds])).toEqual([
      ["a", ["stall"]],
      ["b", ["stall"]],
      ["c", ["stall", "courier"]],
      ["d", ["supply", "fold"]],
      ["m", ["stall"]],
      ["o", ["stall"]],
    ]);
    expect(p.people[0]).toMatchObject({ seller: { type: "hourly", rate: 50 }, courier: 150 });
    expect(kindsOf(person("f", { work_types: ["folder"] }))).toEqual(["fold"]);
    expect(kindsOf(person("n", { role: "owner", roles: ["owner"], work_types: [] }))).toEqual([]);
  });
});

describe("planWeekSave", () => {
  it("staffs an empty week, and the budget is exactly what was given", () => {
    const s = state();
    const after = runAll(s, stepsOf(s, form(s, {
      "stall:s1:0": { employeeId: "a", end: "13:30" },
      "stall:s2:0": { employeeId: "b", amount: 9999 }, // has a pay: the typed amount is ignored
      supply: { employeeId: "d" },
      fold: { employeeId: "d" },
      courier: { employeeId: "c", amount: 180 },
    })));
    expect(money(after)).toEqual({ a: 225, b: 250, c: 180 });
    expect(after.budget).toBe(655);
    expect(after.shifts).toHaveLength(4);
    expect(after.shifts.every((x) => x.work_date === FRI)).toBe(true);
  });
  it("the plan's total is the payroll's total", () => {
    const s = state({ budget: 5000 });
    const after = runAll(s, stepsOf(s, form(s, { "stall:s1:0": { employeeId: "c" }, courier: { employeeId: "c", amount: 90 }, supply: { employeeId: "d" }, fold: { employeeId: "d" } })));
    const p = buildWeekPlan(after);
    const total = weekPlanTotal(p);
    const budget = { weekStart: WEEK, amount: after.budget, allocations: after.allocations };
    expect(total).toBe(sumPayroll(computePayroll(after.employees, after.shifts, new Map(), undefined, budget, after.ctx, WEEK)));
  });
  it("no pay set: the typed amount, or 0", () => {
    const s = state({ defaults: parsePayDefaults(null) });
    expect(money(runAll(s, stepsOf(s, form(s, { "stall:s1:0": { employeeId: "a", amount: 220 }, "stall:s2:0": { employeeId: "b" } }))))).toEqual({ a: 220 });
  });
  it("own pay", () => {
    const s = state({ defaults: parsePayDefaults({ seller: { pay_type: "hourly", pay_rate: 50 }, seller_own: { a: { pay_type: "per_shift", pay_rate: 400 } }, courier: 150, courier_own: { c: 170 } }) });
    expect(money(runAll(s, stepsOf(s, form(s, { "stall:s1:0": { employeeId: "a" }, courier: { employeeId: "c" } }))))).toEqual({ a: 400, c: 170 });
  });
  it("courier: typed (0 too), else the set pay, else 0", () => {
    const s = state();
    const pay = (x: WeekPlanState, amount: number | null) => money(runAll(x, stepsOf(x, form(x, { courier: { employeeId: "c", amount } }))));
    expect(pay(s, 80)).toEqual({ c: 80 });
    expect(pay(s, 0)).toEqual({});
    expect(pay(s, null)).toEqual({ c: 150 });
    expect(pay(state({ defaults: parsePayDefaults(null) }), null)).toEqual({});
  });
  it("one person in two slots gets both, and saving again as shown keeps it", () => {
    const s = state();
    const after = runAll(s, stepsOf(s, form(s, { "stall:s1:0": { employeeId: "c" }, courier: { employeeId: "c", amount: 80 } })));
    expect(money(after)).toEqual({ c: 330 });
    expect(stepsOf(after, form(after))).toEqual([]);
  });
  it("changes a person in place and moves the money", () => {
    const s = state({ shifts: [shift("1", "a")], allocations: new Map([["a", 250]]), budget: 250 });
    const steps = stepsOf(s, form(s, { "stall:s1:0": { employeeId: "b" } }));
    expect(steps).toEqual([
      { type: "dropAllocations", employeeIds: ["a"] },
      { type: "updateShift", id: "1", employee_id: "b", start_time: "09:00", end_time: "14:00" },
      { type: "saveAllocations", rows: [{ employee_id: "b", amount: 250 }] },
    ]);
  });
  it("someone removed loses the shift and the money; an emptied week has budget 0", () => {
    const s = state({ shifts: [shift("1", "a")], courierId: "c", allocations: new Map([["a", 250], ["c", 100]]), budget: 500 });
    const after = runAll(s, stepsOf(s, form(s, { "stall:s1:0": { employeeId: null }, courier: { employeeId: null } })));
    expect(shape(after)).toEqual({ money: {}, budget: 0, courier: null, shifts: [] });
  });
  it("other days, other types and closed stalls are never touched, and that money stays", () => {
    const thursday = shift("t", "a", "s1", { work_date: THU });
    const closedStall = shift("k", "m", "s3");
    const courierShift = shift("r", "c", null, { shift_type: "courier" });
    const s = state({ shifts: [thursday, closedStall, courierShift, shift("1", "b")], allocations: new Map([["a", 90], ["m", 60], ["c", 30], ["b", 250], ["o", 500]]), budget: 2000 });
    expect(buildWeekPlan(s).elsewhere).toBe(680);
    const after = runAll(s, stepsOf(s, form(s, { "stall:s1:0": { employeeId: null } })));
    expect(after.shifts.map((x) => x.id)).toEqual(["t", "k", "r"]);
    expect(money(after)).toEqual({ a: 90, c: 30, m: 60, o: 500 });
    expect(after.budget).toBe(680);
  });
  it("a second pickup is shown, and each one is changed on its own", () => {
    const p1 = shift("p1", "d", null, { shift_type: "supply", start_time: "07:00:00", end_time: "09:00:00" });
    const s = state({ shifts: [p1, { ...p1, id: "p2", start_time: "08:00:00" }], budget: 0 });
    expect(buildWeekPlan(s).slots.filter((x) => x.kind === "supply").map((x) => [x.key, x.employeeId, x.amount])).toEqual([["supply:p1", "d", 350], ["supply:p2", "d", 350]]);
    expect(stepsOf(s, form(s))).toEqual([]);
    expect(stepsOf(s, form(s, { supply: { employeeId: null } }))).toEqual([{ type: "deleteShifts", ids: ["p1"] }]);
  });
  it("sending an untouched week writes nothing, also an empty or partly filled one", () => {
    expect(stepsOf(state(), form(state()))).toEqual([]);
    const s = state({ shifts: [shift("1", "a")], allocations: new Map([["a", 250]]), budget: 250 });
    expect(stepsOf(s, form(s))).toEqual([]);
  });

  describe("rejects", () => {
    const s = state({ shifts: [shift("1", "a")] });
    it("a closed week and a past week", () => {
      expect(errorOf({ ...s, closed: true }, form(s))).toMatchObject({ status: 409, error: "השבוע הזה כבר נסגר" });
      expect(errorOf({ ...s, currentWeekStart: "2027-01-03" }, form(s))?.status).toBe(409);
      expect(errorOf({ ...s, currentWeekStart: "2026-12-20" }, form(s))).toBeNull();
    });
    it("unknown, inactive, deleted or unfit people", () => {
      expect(errorOf(s, form(s, { "stall:s1:0": { employeeId: "zzz" } }))?.error).toContain("לא נמצא");
      expect(errorOf(s, form(s, { "stall:s1:0": { employeeId: "x" } }))?.error).toContain("לא פעיל");
      expect(errorOf(s, form(s, { courier: { employeeId: "a" } }))?.error).toContain("לא מוגדר");
      const gone = { ...s, employees: [person("a", { deleted_at: "2026-01-01" })] };
      expect(errorOf(gone, form(gone, { "stall:s1:0": { end: "13:00" } }))?.error).toContain("לא פעיל");
    });
    it("whoever already holds the slot may stay", () => {
      const held = state({ courierId: "a" });
      expect(errorOf(held, form(held, { courier: { amount: 70 } }))).toBeNull();
    });
    it("bad hours", () => {
      for (const h of [{ start: "14:00", end: "14:00" }, { start: "15:00", end: "14:00" }, { start: null }, { end: "25:00" }, { start: "9:00" }]) {
        expect(errorOf(s, form(s, { "stall:s1:0": h }))?.error).toMatch(/שעת/);
      }
    });
    it("unknown or duplicate slots, and a closed stall", () => {
      for (const key of ["stall:nope:0", "stall:s1", "bla"]) expect(errorOf(s, { ...form(s), slots: [{ ...form(s, { courier: {} }).slots[0], key }] })?.error).toContain("לא מוכר");
      expect(errorOf(s, form(s, { "stall:s3:0": {} }))?.error).toContain("לא פעיל");
      const f = form(s, { supply: {} });
      expect(errorOf(s, { ...f, slots: [...f.slots, f.slots[0]] })?.error).toContain("פעמיים");
    });
    it("one person in two stalls at the same time, but one after the other is fine", () => {
      expect(errorOf(s, form(s, { "stall:s2:0": { employeeId: "a", start: "13:00", end: "15:00" } }))?.error).toContain("בשני דוכנים (כיכר, פינתי)");
      expect(errorOf(s, form(s, { "stall:s1:1": { employeeId: "a" } }))?.error).toContain("פעמיים בדוכן פינתי");
      expect(errorOf(s, form(s, { "stall:s2:0": { employeeId: "a", start: "14:00", end: "16:00" } }))).toBeNull();
    });
  });

  it("stopped after any step, the week is valid and the same save finishes it", () => {
    const base = state({
      shifts: [shift("1", "a"), shift("2", "b", "s1", { start_time: "11:00:00" }), shift("3", "m", "s2"), shift("t", "a", "s1", { work_date: THU }), shift("p", "d", null, { shift_type: "supply" })],
      courierId: "c",
      allocations: new Map([["a", 250], ["b", 150], ["m", 200], ["c", 100], ["x", 40]]),
      budget: 900,
    });
    const saves: Changes[] = [
      { "stall:s1:0": { employeeId: null }, "stall:s1:1": { employeeId: "o" }, "stall:s2:0": { employeeId: "b", end: "20:00" }, fold: { employeeId: "d" }, courier: { employeeId: null } },
      { "stall:s1:0": { employeeId: "m" }, "stall:s1:1": { employeeId: null }, "stall:s2:0": { employeeId: "a" }, supply: { employeeId: null }, courier: { amount: 700 } },
      { "stall:s1:2": { employeeId: "o" }, supply: { start: "06:00", end: "08:00" } },
    ];
    for (const start of [base, { ...base, budget: null }, { ...base, budget: 10 }]) {
      for (const changes of saves) {
        const save = form(start, changes);
        const steps = stepsOf(start, save);
        const done = runAll(start, steps);
        expect(done.budget).toBe(given(done));
        expect(stepsOf(done, save)).toEqual([]);
        for (let i = 0; i <= steps.length; i++) {
          const half = runAll(start, steps.slice(0, i));
          if (start === base) expect(given(half)).toBeLessThanOrEqual(half.budget!);
          expect(shape(runAll(half, stepsOf(half, save)))).toEqual(shape(done));
        }
      }
    }
  });
});

describe("runWeekSave", () => {
  const ids = (s: WeekPlanState) => s.shifts.map((x) => x.id);
  /** A database shared by several saves; every call takes a random moment. */
  function database(start: WeekPlanState, random: () => number) {
    const db = { now: start, writes: 0, locked: false };
    const wait = async (max: number) => {
      for (let n = Math.floor(random() * max); n > 0; n--) await Promise.resolve();
    };
    return {
      db,
      io: {
        load: async () => {
          await wait(6);
          const seen = db.now;
          await wait(6);
          return seen;
        },
        run: async (step: WeekPlanStep) => {
          await wait(6);
          db.now = run(db.now, step);
          db.writes++;
          await wait(6);
        },
        lock: async () => {
          let waited = false;
          for (await wait(6); db.locked; await wait(6)) {
            waited = true;
            await Promise.resolve();
          }
          db.locked = true;
          return {
            waited,
            release: async () => {
              await wait(6);
              db.locked = false;
            },
          };
        },
      },
    };
  }
  /** Repeatable random numbers (mulberry32). */
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const one = { "stall:s1:0": { employeeId: "a" }, supply: { employeeId: "d" }, courier: { employeeId: "c", amount: 90 } };
  const two = { "stall:s1:0": { employeeId: "b", end: "12:00" }, "stall:s2:0": { employeeId: "m" }, supply: { employeeId: "d", start: "06:00" }, fold: { employeeId: "d" } };

  it("one after the other: the last one stays, and repeating it writes nothing", async () => {
    const start = state();
    const { db, io } = database(start, seeded(1));
    await runWeekSave(form(start, one), io);
    const last = form(db.now, two);
    expect((await runWeekSave(last, io)).ok).toBe(true);
    const kinds = db.now.shifts.map((x) => [x.shift_type, x.employee_id, x.start_time, x.end_time].join("|")).sort();
    expect(kinds).toEqual(["fold|d|14:00|16:00", "stall|b|09:00|12:00", "stall|m|09:00|14:00", "supply|d|06:00|09:00"]);
    expect(money(db.now)).toEqual({ b: 150, c: 90, m: 250 });
    const writes = db.writes;
    const before = ids(db.now);
    await runWeekSave(last, io);
    expect(db.writes).toBe(writes);
    expect(ids(db.now)).toEqual(before);
  });

  it("at the same moment: every row is one of the two, the loser is told, no double shifts, budget = given", async () => {
    const more = { ...shift("h", "d", null, { shift_type: "supply" }), start_time: "10:00:00", end_time: "11:00:00" };
    const starts = [state(), state({ shifts: [shift("0", "o"), shift("p", "d", null, { shift_type: "supply", start_time: "07:00:00" }), more], allocations: new Map([["o", 250]]), budget: 250, courierId: "c" })];
    for (const start of starts) {
      const saves = [form(start, one), form(start, two)];
      // Whoever comes first saves everything; the other one only what doesn't touch it.
      const after = (x: WeekPlanSave, y: WeekPlanSave) => {
        const first = runAll(start, stepsOf(start, x));
        return shape(runAll(first, stepsOf(first, y)));
      };
      const ends = [after(saves[0], saves[1]), after(saves[1], saves[0])];
      for (let seed = 1; seed <= 1000; seed++) {
        const { db, io } = database(start, seeded(seed));
        const results = await Promise.all(saves.map((x) => runWeekSave(x, io)));
        expect(results.map((x) => (x.ok ? x.rejected.length > 0 : null)).sort()).toEqual([false, true]);
        expect(ends).toContainEqual(shape(db.now));
        expect(db.now.budget).toBe(given(db.now));
        expect(db.locked).toBe(false);
      }
    }
  });

  it("the same save twice at the same moment leaves one of each", async () => {
    const start = state();
    const save = form(start, two);
    for (let seed = 1; seed <= 500; seed++) {
      const { db, io } = database(start, seeded(seed));
      await Promise.all([runWeekSave(save, io), runWeekSave(save, io)]);
      expect(shape(db.now)).toEqual(shape(runAll(start, stepsOf(start, save))));
    }
  });

  it("a budget changed by another screen meanwhile is put right", async () => {
    const start = state();
    const { db, io } = database(start, seeded(3));
    let once = true;
    const run2 = async (step: WeekPlanStep) => {
      await io.run(step);
      if (step.type === "saveAllocations" && once) {
        once = false;
        db.now = { ...db.now, budget: 5000 };
      }
    };
    expect((await runWeekSave(form(start, one), { ...io, run: run2 })).ok).toBe(true);
    expect(db.now.budget).toBe(given(db.now));
  });

  it("gives the turn back when a write fails, and writes nothing without a turn", async () => {
    const start = state();
    const { db, io } = database(start, seeded(4));
    const fail = async () => {
      throw new Error("down");
    };
    await expect(runWeekSave(form(start, one), { ...io, run: fail })).rejects.toThrow("down");
    expect(db.locked).toBe(false);
    expect(await runWeekSave(form(start, one), { ...io, lock: async () => null })).toMatchObject({ ok: false, status: 409 });
    expect(await runWeekSave(form(start, one), { ...io, before: async () => "לא" })).toMatchObject({ ok: false, error: "לא" });
    expect(db.writes).toBe(0);
  });
});

describe("bugs the reviewer found", () => {
  const plan = (s: WeekPlanState) => buildWeekPlan(s);
  const slotOf = (s: WeekPlanState, name: string) => plan(s).slots.find((x) => x.key === keyOf(s, name))!;
  const save = (s: WeekPlanState, body: WeekPlanSave) => runAll(s, stepsOf(s, body));
  const payroll = (s: WeekPlanState) =>
    sumPayroll(
      applyPayExclusions(
        computePayroll(s.employees, s.shifts, new Map(), undefined, { weekStart: WEEK, amount: s.budget, allocations: s.allocations }, s.ctx, WEEK),
        WEEK,
        s.exclusions,
        s.ctx.entries,
      ),
    );
  const pickup = (id: string, who: string) => shift(id, who, null, { shift_type: "supply", start_time: "07:00:00", end_time: "09:00:00" });
  const twoSellers = () => state({ shifts: [shift("1", "a"), shift("2", "b")], allocations: new Map([["a", 200], ["b", 250]]), budget: 450 });

  it("1: clearing the first of two sellers never removes the second, and undo brings back who, hours and money", () => {
    const s = twoSellers();
    const shown = plan(s);
    const edits = pickPerson(shown, {}, shown.slots[0], null);
    const undo = editsBack(viewPlan(shown, {}, false), [shown.slots[0].key]);
    const after = save(s, toSave(shown, edits, {})!);
    expect(after.shifts.map((x) => x.employee_id)).toEqual(["b"]);
    const fresh = plan(after);
    const left = afterSave(shown, { plan: fresh, sent: edits, refused: [], notice: null }, edits);
    expect(left).toEqual({});
    const more = save(after, toSave(fresh, pickPerson(fresh, left, fresh.slots.find((x) => x.kind === "supply")!, "d"), {})!);
    expect(more.shifts.filter((x) => x.shift_type === "stall").map((x) => x.employee_id)).toEqual(["b"]);
    // 200 was typed by hand once; the rate would give 250.
    const back = save(more, toSave(plan(more), undo, {})!);
    expect(money(back)).toEqual({ a: 200, b: 250 });
    expect(back.shifts.filter((x) => x.shift_type === "stall").map((x) => x.employee_id).sort()).toEqual(["a", "b"]);
    expect(viewPlan(plan(back), {}, false).slots.filter((x) => x.slot.stallId === "s1")).toHaveLength(2);
  });
  it("1: the same with two pickups, and folding doesn't follow then", () => {
    const s = state({ employees: [person("d", { work_types: ["supply_runner"] }), person("e", { work_types: ["supply_runner"] })], shifts: [pickup("1", "d"), pickup("2", "e")], budget: 0 });
    const shown = plan(s);
    const edits = pickPerson(shown, {}, shown.slots.find((x) => x.key === "supply:1")!, null);
    expect(Object.keys(edits)).toEqual(["supply:1"]);
    expect(save(s, toSave(shown, edits, {})!).shifts.map((x) => x.id)).toEqual(["2"]);
  });
  it("1: a place keeps its key when someone is chosen and when it is emptied", () => {
    const s = state();
    const key = keyOf(s, "stall:s1:0");
    const filled = save(s, form(s, { "stall:s1:0": { employeeId: "a" } }));
    expect(keyOf(filled, "stall:s1:0")).toBe(key);
    const held = twoSellers();
    const emptied = save(held, form(held, { "stall:s1:0": { employeeId: null }, "stall:s1:1": { employeeId: null } }));
    expect(buildWeekPlan(emptied, ["stall:s1:1"]).slots[0].key).toBe("stall:s1:1");
  });

  it("2: a stale screen changes only its own row", () => {
    const s = state({ shifts: [shift("1", "a")], allocations: new Map([["a", 250]]), budget: 250 });
    const body = form(s, { supply: { employeeId: "d" } });
    const other = state({ shifts: [shift("1", "b", "s1", { start_time: "10:00:00" })], allocations: new Map([["b", 200]]), budget: 200 });
    const after = save(other, body);
    expect(after.shifts.map((x) => [x.shift_type, x.employee_id, x.start_time.slice(0, 5)])).toEqual([["stall", "b", "10:00"], ["supply", "d", "07:00"]]);
    expect(money(after)).toEqual({ b: 200 });
  });
  it("2: the same row changed elsewhere is refused, the other rows are saved", () => {
    const s = state({ shifts: [shift("1", "a")], allocations: new Map([["a", 250]]), budget: 250 });
    const other = { ...s, shifts: [shift("1", "b")], allocations: new Map([["b", 250]]) };
    const got = planWeekSave(other, form(s, { "stall:s1:0": { end: "12:00" }, courier: { employeeId: "c", amount: 90 } }));
    expect(got).toMatchObject({ ok: true, rejected: [{ key: "stall:s1:1" }] });
    if (got.ok) expect(money(runAll(other, got.steps))).toEqual({ b: 250, c: 90 });
    // Already as asked: not a conflict, and nothing to write.
    expect(planWeekSave(other, form(s, { "stall:s1:0": { employeeId: "b" } }))).toEqual({ ok: true, steps: [], rejected: [] });
  });
  it("2: a typed amount that was changed elsewhere, a place filled elsewhere, a row removed elsewhere", () => {
    const s = state({ courierId: "c", allocations: new Map([["c", 100]]), budget: 100 });
    const paid = { ...s, allocations: new Map([["c", 130]]), budget: 130 };
    expect(errorOf(paid, form(s, { courier: { amount: 90 } }))?.error).toContain("השתנה בינתיים");
    const empty = state();
    const filled = state({ shifts: [shift("9", "b")], budget: 0 });
    const body = form(empty, { "stall:s1:0": { employeeId: "a", placeEmpty: true } });
    expect(errorOf(filled, body)?.error).toContain("השתנה בינתיים");
    expect(errorOf(empty, form(filled, { "stall:s1:0": { end: "12:00" } }))?.error).toContain("השתנה בינתיים");
  });

  it("3: without a rate and an amount, whoever is there keeps their money", () => {
    const s = state({ shifts: [shift("1", "a")], allocations: new Map([["a", 250]]), budget: 250 });
    const none = { ...s, defaults: parsePayDefaults(null) };
    expect(money(save(none, form(s, { supply: { employeeId: "d" } })))).toEqual({ a: 250 });
    expect(money(save(none, form(s, { "stall:s1:0": { end: "13:00", amount: null } })))).toEqual({ a: 250 });
    expect(stepsOf(none, { week: WEEK, slots: [], reprice: true })).toEqual([]);
  });

  it("5: one change doesn't reprice others or touch money without a slot; reprice does the sellers", () => {
    const s = state({ shifts: [shift("1", "a"), shift("2", "b", "s2")], allocations: new Map([["a", 300], ["b", 250], ["m", 70]]), budget: 900 });
    expect(plan(s)).toMatchObject({ elsewhere: 70, unsplit: 280, elsewherePeople: [{ id: "m", name: "M", amount: 70 }] });
    const after = save(s, form(s, { "stall:s2:0": { end: "13:00" } }));
    expect(money(after)).toEqual({ a: 300, b: 200, m: 70 });
    expect(after.budget).toBe(570);
    const all = save(after, { week: WEEK, slots: [], reprice: true });
    expect(money(all)).toEqual({ a: 250, b: 200, m: 70 });
    expect(money(save(all, { week: WEEK, slots: [], removeElsewhere: ["m"] }))).toEqual({ a: 250, b: 200 });
  });
  it("5: money without a slot stays apart when that person gets one", () => {
    const s = state({ allocations: new Map([["a", 70]]), budget: 70 });
    const after = save(s, form(s, { "stall:s1:0": { employeeId: "a" } }));
    expect(money(after)).toEqual({ a: 320 });
    expect(plan(after)).toMatchObject({ elsewhere: 70 });
    expect(slotOf(after, "stall:s1:0").amount).toBe(250);
    expect(money(save(after, form(after, { "stall:s1:0": { employeeId: null } })))).toEqual({ a: 70 });
  });
  it("5: says how much of an unsplit budget went away", async () => {
    let s = state({ budget: 900 });
    const io = { load: async () => s, lock: async () => ({ waited: false, release: async () => {} }), run: async (x: WeekPlanStep) => void (s = run(s, x)) };
    expect(await runWeekSave(form(s, { "stall:s1:0": { employeeId: "a" } }), io)).toMatchObject({ ok: true, unsplitRemoved: 900 });
    expect(s.budget).toBe(250);
    expect(await runWeekSave(form(s, { "stall:s2:0": { employeeId: "b" } }), io)).toMatchObject({ ok: true, unsplitRemoved: 0 });
  });

  it("6: the total is the payroll's, with ✗ marks and an unsplit budget; the ring sums to it", () => {
    const entry = { id: "e", week_start: WEEK, employee_id: "b", description: "בונוס", amount: 100 };
    const base = { shifts: [shift("1", "a"), shift("2", "b", "s2"), pickup("3", "d")], allocations: new Map([["a", 250], ["b", 250], ["m", 70]]), budget: 900 };
    for (const [s, not] of [
      [state(base), 0],
      [state({ budget: 900 }), 0],
      [state({ ...base, exclusions: new Set([exclusionKey(WEEK, "a", "base"), exclusionKey(WEEK, "d", "base")]) }), 0],
      [state({ ...base, exclusions: new Set([exclusionKey(WEEK, "m", "base")]) }), 0],
      [state({ ...base, ctx: buildPayContext([], [entry]) }), 100],
    ] as [WeekPlanState, number][]) {
      const p = plan(s);
      expect(p.notIncluded).toBe(not);
      expect(weekPlanTotal(p)).toBe(Math.round((payroll(s) - not) * 100) / 100);
      const v = viewPlan(p, {}, false);
      expect(weekPlanTotal(p, v)).toBe(weekPlanTotal(p));
      expect(costSlices(p, v).reduce((a, x) => a + x.amount, 0)).toBeCloseTo(weekPlanTotal(p), 5);
    }
  });
  it("6: one person's pickup and folding are rounded as in the payroll", () => {
    for (const rate of [30.05, 33.35, 38.75]) {
      const s = state({
        employees: [person("d", { work_types: ["supply_runner"], pay_type: "hourly", pay_rate: rate })],
        shifts: [{ ...pickup("1", "d"), end_time: "08:50" }, shift("2", "d", null, { shift_type: "fold", start_time: "14:00", end_time: "15:55" })],
      });
      expect(weekPlanTotal(plan(s))).toBe(payroll(s));
    }
  });

  it("7: seller and courier by one person keep their own parts when the rate changes or one is removed", () => {
    const none = state({ defaults: parsePayDefaults(null) });
    const s = save(none, form(none, { "stall:s1:0": { employeeId: "c", amount: 200 }, courier: { employeeId: "c", amount: 150 } }));
    expect(money(s)).toEqual({ c: 350 });
    const raised = { ...s, defaults: parsePayDefaults({ seller: { pay_type: "hourly", pay_rate: 60 } }) };
    expect([slotOf(raised, "stall:s1:0").amount, slotOf(raised, "courier").amount]).toEqual([200, 150]);
    expect(money(save(raised, { week: WEEK, slots: [], reprice: true }))).toEqual({ c: 450 });
    expect(money(save(s, form(s, { courier: { employeeId: null } })))).toEqual({ c: 200 });
    expect(money(save(s, form(s, { "stall:s1:0": { employeeId: null } })))).toEqual({ c: 150 });
  });
  it("7: stopped midway, the parts are still told apart and trying again ends the same", () => {
    const none = state({ defaults: parsePayDefaults(null) });
    const two = save(none, form(none, { "stall:s1:0": { employeeId: "c", amount: 200 }, courier: { employeeId: "c", amount: 150 } }));
    const loose = state({ allocations: new Map([["a", 70]]), budget: 70 });
    for (const [s, changes] of [
      [two, { courier: { amount: 300 } }],
      [two, { courier: { amount: 20 } }],
      [two, { "stall:s1:0": { amount: 10 } }],
      [loose, { "stall:s1:0": { employeeId: "a" } }],
    ] as [WeekPlanState, Changes][]) {
      const body = form(s, changes);
      const steps = stepsOf(s, body);
      const done = shape(runAll(s, steps));
      for (let i = 0; i <= steps.length; i++) expect(shape(save(runAll(s, steps.slice(0, i)), body))).toEqual(done);
    }
  });

  it("low: someone inactive in one slot blocks only that row", () => {
    const s = state({ shifts: [shift("1", "x")] });
    expect(errorOf(s, form(s, { supply: { employeeId: "d" } }))).toBeNull();
    const got = planWeekSave(s, form(s, { "stall:s1:0": { end: "12:00" }, supply: { employeeId: "d" } }));
    expect(got).toMatchObject({ ok: true, rejected: [{ key: "stall:s1:1" }], steps: [{ type: "insertShifts" }, { type: "setBudget" }] });
  });

  it("screen and server agree on the amount of every change", () => {
    const s = twoSellers();
    const shown = plan(s);
    const edits: PlanEdits = { "stall:s1:1": { end: "12:30" }, ...pickPerson(shown, {}, shown.slots.find((x) => x.stallId === "s2")!, "c") };
    const after = save(s, toSave(shown, edits, {})!);
    expect(weekPlanTotal(plan(after))).toBe(weekPlanTotal(shown, viewPlan(shown, edits, false)));
  });
});

describe("a forecast until the stall closes", () => {
  const two = [shift("1", "a"), shift("2", "b", "s1", { end_time: "12:00:00" })];
  const plan = (closedAt: Record<string, string>, over: Partial<WeekPlanState> = {}) =>
    buildWeekPlan(state({ defaults: HOURLY, shifts: two, budget: 400, allocations: new Map([["a", 250], ["b", 150]]), closedAt, ...over }));
  const row = (v: ReturnType<typeof viewPlan>, id: string) => v.slots.find((s) => s.employeeId === id)!;
  it("before closing it is a forecast, with nothing to update", () => {
    const v = viewPlan(plan({}), {}, false);
    expect(v.forecast).toBe(true);
    expect(row(v, "a")).toMatchObject({ forecast: true, actual: null, amount: 250 });
  });
  it("closed later: suggested only to whoever is there until the end, and taken in one tap", () => {
    const p = plan({ s1: "14:33" });
    const v = viewPlan(p, {}, false);
    expect(row(v, "a").actual).toEqual({ end: "14:35", amount: 279.17 });
    expect(row(v, "b").actual).toBeNull();
    const after = viewPlan(p, takeActual(v, {}), false);
    expect(row(after, "a")).toMatchObject({ end: "14:35", amount: 279.17, actual: null, forecast: false });
    expect(after.forecast).toBe(false);
  });
  it("closed about on time, or before the day started: nothing to suggest", () => {
    expect(row(viewPlan(plan({ s1: "14:07" }), {}, false), "a").actual).toBeNull();
    expect(row(viewPlan(plan({ s1: "08:00" }), {}, false), "a").actual).toBeNull();
  });
  it("one amount per shift, and a closed week, are never a forecast", () => {
    const flat = parsePayDefaults({ seller: { pay_type: "per_shift", pay_rate: 250 } });
    expect(viewPlan(plan({ s1: "16:00" }, { defaults: flat }), {}, false)).toMatchObject({ forecast: false });
    expect(viewPlan(plan({ s1: "16:00" }), {}, true).forecast).toBe(false);
  });
});
