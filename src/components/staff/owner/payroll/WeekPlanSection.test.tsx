import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildPayContext } from "@/lib/staff/pay-context";
import { parsePayDefaults } from "@/lib/staff/pay-defaults";
import { buildWeekPlan, runWeekSave, type PlanEmployee, type PlanShift, type WeekPlanState, type WeekPlanStep } from "@/lib/staff/owner/week-plan";
import type { WeekPlanSave } from "@/lib/staff/owner/week-plan-types";
import { STAFF_REFRESH_EVENT } from "@/lib/staff/refresh";

// Long flows: a busy computer needs more than the usual 5 seconds.
vi.setConfig({ testTimeout: 20_000 });

// The screen against the real decisions of the server, with a week in memory instead of the database.

const WEEK = "2026-12-27";
const person = (id: string, full_name: string): PlanEmployee => ({
  id,
  full_name,
  role: "worker",
  roles: [],
  work_types: ["stall_seller"],
  pay_type: null,
  pay_rate: null,
  is_active: true,
  deleted_at: null,
});
const shift = (id: string, employee_id: string): PlanShift => ({
  id,
  employee_id,
  stall_id: "s1",
  work_date: "2027-01-01",
  start_time: "09:00:00",
  end_time: "14:00:00",
  shift_type: "stall",
});

let db: WeekPlanState;
let puts: WeekPlanSave[];
let failing: boolean;

function run(x: WeekPlanStep) {
  const money = new Map(db.allocations);
  if (x.type === "dropAllocations") x.employeeIds.forEach((id) => money.delete(id));
  if (x.type === "saveAllocations") x.rows.forEach((r) => money.set(r.employee_id, r.amount));
  db = { ...db, allocations: money };
  if (x.type === "updateShift") db = { ...db, shifts: db.shifts.map((y) => (y.id === x.id ? { ...y, employee_id: x.employee_id, start_time: x.start_time, end_time: x.end_time } : y)) };
  if (x.type === "insertShifts") db = { ...db, shifts: [...db.shifts, ...x.rows] };
  if (x.type === "deleteShifts") db = { ...db, shifts: db.shifts.filter((y) => !x.ids.includes(y.id)) };
  if (x.type === "setBudget") db = { ...db, budget: x.amount };
  if (x.type === "saveParts") db = { ...db, parts: x.parts };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.resetModules(); // the screen keeps the last plan between visits
  puts = [];
  failing = false;
  db = {
    weekStart: WEEK,
    currentWeekStart: WEEK,
    closed: false,
    employees: [person("a", "אבי כהן"), person("b", "בני לוי"), person("c", "גילה דן")],
    stalls: [{ id: "s1", name: "פינתי", is_active: true }],
    shifts: [shift("1", "a"), shift("2", "b")],
    courierId: null,
    budget: 520,
    allocations: new Map([["a", 200], ["b", 250], ["c", 70]]),
    parts: {},
    defaults: parsePayDefaults({ seller: { pay_type: "hourly", pay_rate: 50 } }),
    ctx: buildPayContext([], []),
    exclusions: new Set(),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/work-requests")) return json({ ready: true, friday: null, people: [] });
      if (init?.method !== "PUT") return json(buildWeekPlan(db));
      const save = JSON.parse(String(init.body)) as WeekPlanSave;
      puts.push(save);
      if (failing) return json({ error: "אין חיבור למסד" }, 500);
      const r = await runWeekSave(save, { load: async () => db, lock: async () => ({ waited: false, release: async () => {} }), run: async (x) => run(x) });
      if (!r.ok) return json({ error: r.error, plan: r.state && buildWeekPlan(r.state) }, r.status);
      const plan = buildWeekPlan(r.state, save.slots.filter((x) => !x.employeeId).map((x) => x.key));
      return r.rejected.length ? json({ error: r.rejected.map((x) => x.error).join(". "), plan, rejected: r.rejected }, 409) : json(plan);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open() {
  const { WeekPlanSection } = await import("./WeekPlanSection");
  render(<WeekPlanSection active onSaved={() => {}} />);
  await screen.findByText("מי עובד בשישי");
}
const row = (name: RegExp) => screen.getByRole("button", { name, expanded: undefined });
const who = () => db.shifts.map((x) => x.employee_id).sort();
const saved = (n: number) => waitFor(() => expect(puts).toHaveLength(n));

it("removing the first seller leaves the second, and undo brings back the same money", async () => {
  await open();
  fireEvent.click(row(/^פינתי.*אבי/));
  fireEvent.click(screen.getByRole("button", { name: "אף אחד" }));
  await waitFor(() => expect(who()).toEqual(["b"]));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("נשמר"));
  expect(screen.queryByRole("button", { name: /אבי כהן/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /ביטול השינוי/ }));
  await waitFor(() => expect(who()).toEqual(["a", "b"]));
  expect(Object.fromEntries(db.allocations)).toEqual({ a: 200, b: 250, c: 70 });
});

it("a row changed elsewhere is not overwritten; the owner sees why, and the new state", async () => {
  await open();
  db = { ...db, shifts: [shift("1", "c"), shift("2", "b")] };
  fireEvent.click(row(/^פינתי.*אבי/));
  fireEvent.change(screen.getByLabelText("פינתי, עד שעה"), { target: { value: "12:00" } });
  await saved(1);
  await screen.findByText(/לא הכול נשמר/, {}, { timeout: 9000 });
  expect(who()).toEqual(["b", "c"]);
  expect(row(/^פינתי.*גילה/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "הבנתי" }));
  expect(puts).toHaveLength(1);
});

it("after a failure, trying again saves the change", async () => {
  await open();
  failing = true;
  fireEvent.click(row(/^פינתי.*אבי/));
  fireEvent.click(within(screen.getByRole("group", { name: "מי בפינתי" })).getByRole("button", { name: "גילה" }));
  await screen.findByText(/אין חיבור למסד/);
  failing = false;
  fireEvent.click(screen.getByRole("button", { name: "לנסות שוב" }));
  await waitFor(() => expect(who()).toEqual(["b", "c"]));
  expect(Object.fromEntries(db.allocations)).toEqual({ b: 250, c: 320 });
});

it("money without a slot is taken off only after a second tap, and prices stay until asked", async () => {
  await open();
  fireEvent.click(row(/^קבוע לשבוע/));
  fireEvent.click(screen.getByRole("button", { name: "להוריד את השכר של גילה דן" }));
  expect(puts).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "להוריד?" }));
  await waitFor(() => expect(Object.fromEntries(db.allocations)).toEqual({ a: 200, b: 250 }));
  fireEvent.click(await screen.findByRole("button", { name: "לעדכן סכומים" }));
  await waitFor(() => expect(Object.fromEntries(db.allocations)).toEqual({ a: 250, b: 250 }));
  expect(db.budget).toBe(500);
});

it("a waiting change is dropped when the week turns over", async () => {
  await open();
  fireEvent.click(row(/^פינתי.*אבי/));
  fireEvent.change(screen.getByLabelText("פינתי, עד שעה"), { target: { value: "12:00" } });
  db = { ...db, weekStart: "2027-01-03", currentWeekStart: "2027-01-03", shifts: [] };
  act(() => void window.dispatchEvent(new Event(STAFF_REFRESH_EVENT)));
  await screen.findByText("שישי 8.1");
  await new Promise((r) => setTimeout(r, 1000));
  expect(puts).toHaveLength(0);
});

it("whoever sells at one stall is not offered for another", async () => {
  db = { ...db, stalls: [...db.stalls, { id: "s2", name: "צפון", is_active: true }], shifts: [shift("1", "a")] };
  await open();
  fireEvent.click(row(/^צפון/));
  const group = within(screen.getByRole("group", { name: "מי בצפון" }));
  expect(group.queryByRole("button", { name: /אבי/ })).toBeNull();
  expect(group.getByRole("button", { name: /בני/ })).toBeTruthy();
});

it("sent here for a missing seller, the empty stall is open; without that nothing is", async () => {
  db = { ...db, stalls: [...db.stalls, { id: "s2", name: "צפון", is_active: true }], shifts: [shift("1", "a")] };
  const { WeekPlanSection } = await import("./WeekPlanSection");
  const { unmount } = render(<WeekPlanSection active onSaved={() => {}} show="missing" />);
  await screen.findByRole("group", { name: "מי בצפון" });
  // Closing it is respected: it does not open again.
  fireEvent.click(row(/^צפון/));
  expect(screen.queryByRole("group", { name: "מי בצפון" })).toBeNull();
  unmount();
  await open();
  expect(screen.queryByRole("group", { name: /^מי ב/ })).toBeNull();
});
