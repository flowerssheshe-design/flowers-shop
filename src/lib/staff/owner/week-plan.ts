// "ניהול השבוע" inside "שכר": the decisions behind /api/staff/payroll/week.
// Pure (tested in week-plan.test.ts): what the week looks like, and which
// writes a save needs. The route only loads the state and runs the steps.
//
// Sellers and the courier are paid from the week's budget. Here the budget is
// always exactly what was given to people, because a budget that isn't split
// is counted as pay (budgetRemainderLine).

import { createHash } from "node:crypto";
import { ROLE_LABELS, type StaffRole } from "@/lib/staff/access";
import { applyPayExclusions, exclusionKey } from "@/lib/staff/owner/payments";
import { computePayroll, sumPayroll } from "@/lib/staff/owner/week-math";
import type { PayContext } from "@/lib/staff/pay-context";
import { courierPayFor, sellerPayFor, type PayDefaults } from "@/lib/staff/pay-defaults";
import {
  PAID_RESPONSIBILITIES,
  computeEarnings,
  employeeForWeek,
  isBudgetShift,
  isOwnerEmployee,
  shiftHours,
  weeklyResponsibilityPay,
  type PayEmployee,
} from "@/lib/staff/payroll";
import { hhmm, timeToMinutes } from "@/lib/staff/ops/schedule";
import { addDays } from "@/lib/staff/week";
import type { WeekPlan, WeekPlanKind, WeekPlanPerson, WeekPlanSave, WeekPlanSlot } from "./week-plan-types";
import { weekPlanTotal } from "./week-plan-view";

type ShiftKind = Exclude<WeekPlanKind, "courier">;

/** The hours a new shift starts with: the same as the ops manager's "שיבוץ" (OpsWeek). */
export const DEFAULT_HOURS: Record<ShiftKind, { start: string; end: string }> = {
  stall: { start: "09:00", end: "14:00" },
  supply: { start: "07:00", end: "09:00" },
  fold: { start: "14:00", end: "16:00" },
};

const LABELS = { supply: "איסוף מהספק", fold: "פירוק דוכנים", courier: "שליח" } as const;

export type PlanEmployee = PayEmployee & { full_name: string; work_types?: string[] | null };

export type PlanShift = {
  id: string;
  work_date: string;
  start_time: string;
  end_time: string;
  shift_type: string;
  stall_id: string | null;
  employee_id: string;
};

/** Everything the week is built from, as saved now. */
export type WeekPlanState = {
  weekStart: string;
  currentWeekStart: string;
  closed: boolean;
  employees: PlanEmployee[];
  /** Every stall, in the order it is shown. */
  stalls: { id: string; name: string; is_active: boolean }[];
  /** Every shift of the week, not only Friday's. */
  shifts: PlanShift[];
  courierId: string | null;
  /** null = no budget saved for the week. */
  budget: number | null;
  allocations: Map<string, number>;
  /** How a person's money is divided, for whoever has more than one part. */
  parts: SavedParts;
  defaults: PayDefaults;
  ctx: PayContext;
  /** ✗ marks (exclusionKey). */
  exclusions: Set<string>;
  /** By stall: when its seller closed it on Friday, "HH:MM". */
  closedAt?: Record<string, string>;
};

/**
 * weekly_pay_allocations holds one amount per person. When it is for more than
 * one thing (a stall and the courier), its parts are kept next to it, by slot
 * key; "other" = for no slot. Newest first, and after it the stages before it:
 * a save that stopped midway is understood by the stage that sums to the amount.
 */
export type SavedParts = Record<string, Record<string, number>[]>;

/** One write. A save is a list of these, run in order. */
export type WeekPlanStep =
  | { type: "dropAllocations"; employeeIds: string[] }
  | { type: "updateShift"; id: string; employee_id: string; start_time: string; end_time: string }
  | { type: "insertShifts"; rows: PlanShift[] }
  | { type: "setCourier"; employeeId: string }
  | { type: "setBudget"; amount: number }
  | { type: "saveParts"; parts: SavedParts }
  | { type: "saveAllocations"; rows: { employee_id: string; amount: number }[] }
  | { type: "clearCourier" }
  | { type: "deleteShifts"; ids: string[] };

/** Rows that can't be saved are `rejected`, one by one; the others are saved. */
export type WeekPlanDecision =
  | { ok: true; steps: WeekPlanStep[]; rejected: { key: string; error: string }[] }
  | { ok: false; status: 400 | 409; error: string };

const round2 = (n: number) => Math.round(n * 100) / 100;
const fridayOf = (s: WeekPlanState) => addDays(s.weekStart, 5);

// ---------- What is saved now ----------

/** Friday's shifts of one kind, in the same order on every read (not by hour: editing hours must not move rows). */
function fridayShifts(s: WeekPlanState, kind: ShiftKind, stallId: string | null = null): PlanShift[] {
  const day = fridayOf(s);
  return s.shifts
    .filter((x) => x.work_date === day && x.shift_type === kind && (kind !== "stall" || x.stall_id === stallId))
    .sort((a, b) => a.id.localeCompare(b.id));
}

const placeOf = (kind: WeekPlanKind, stallId: string | null) => (kind === "stall" ? `stall:${stallId}` : kind);

/**
 * The id a new shift in an empty place will get: always the same one, so the
 * row keeps its key and the shift can't be added twice (a shift's id is unique).
 */
function idForEmpty(s: WeekPlanState, place: string): string {
  for (let n = 0; ; n++) {
    const h = createHash("sha256").update(`${fridayOf(s)}|${place}|${n}`).digest("hex");
    const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
    if (!s.shifts.some((x) => x.id === id)) return id;
  }
}

type SavedSlot = Omit<WeekPlanSlot, "amount"> & { shift: PlanShift | null };

/** `keep`: keys the screen just emptied; an empty place goes on under its old key. */
function savedSlots(s: WeekPlanState, keep: string[] = []): SavedSlot[] {
  const out: SavedSlot[] = [];
  const add = (kind: ShiftKind, name: string, stallId: string | null) => {
    const place = placeOf(kind, stallId);
    const shifts = fridayShifts(s, kind, stallId);
    if (shifts.length === 0) {
      const key = keep.find((k) => k.startsWith(`${place}:`)) ?? `${place}:${idForEmpty(s, place)}`;
      out.push({ key, kind, label: name, stallId, employeeId: null, ...DEFAULT_HOURS[kind], shift: null });
    }
    shifts.forEach((x, i) => {
      const label = i === 0 ? name : kind === "stall" ? `${name} · מוכר ${i + 1}` : `${name} · ${i + 1}`;
      out.push({ key: `${place}:${x.id}`, kind, label, stallId, employeeId: x.employee_id, start: hhmm(x.start_time), end: hhmm(x.end_time), shift: x });
    });
  };
  for (const stall of s.stalls.filter((x) => x.is_active)) add("stall", stall.name, stall.id);
  add("supply", LABELS.supply, null);
  add("fold", LABELS.fold, null);
  out.push({ key: "courier", kind: "courier", label: LABELS.courier, stallId: null, employeeId: s.courierId, start: null, end: null, shift: null });
  return out;
}

// ---------- People ----------

const isActive = (e: PlanEmployee) => e.is_active !== false && !e.deleted_at;

function rolesOf(e: PlanEmployee): string[] {
  const roles = Array.isArray(e.roles) ? e.roles : [];
  return roles.includes(e.role) ? roles : [e.role, ...roles];
}

/** The same rules as the ops manager's "שיבוץ" (OpsWeek canDo). */
export function kindsOf(e: PlanEmployee): WeekPlanKind[] {
  const work = e.work_types ?? [];
  const out: WeekPlanKind[] = [];
  if (work.includes("stall_seller") || rolesOf(e).includes("ops_manager")) out.push("stall");
  if (work.includes("supply_runner")) out.push("supply");
  if (work.includes("folder") || work.includes("supply_runner")) out.push("fold");
  if (work.includes("courier")) out.push("courier");
  return out;
}

/** What each active person may be picked for. Whoever already holds a slot this Friday may stay in that kind. */
function kindsByPerson(s: WeekPlanState): Map<string, WeekPlanKind[]> {
  const slots = savedSlots(s);
  return new Map(
    s.employees.filter(isActive).map((e) => {
      const held = slots.filter((x) => x.employeeId === e.id).map((x) => x.kind);
      return [e.id, Array.from(new Set([...kindsOf(e), ...held]))];
    }),
  );
}

/** What the pickup (or folding) pays this person this week; the same choice as computeEarnings. */
export function ratePay(s: Pick<WeekPlanState, "ctx" | "weekStart">, e: PayEmployee, kind: "supply" | "fold"): WeekPlanPerson["supply"] {
  if (isOwnerEmployee(e)) return null;
  const now = employeeForWeek(e, s.ctx, s.weekStart);
  const set = (v: unknown) => v !== null && v !== undefined && v !== "";
  if (kind === "fold" && set(now.fold_pay_rate)) {
    return { type: now.fold_pay_type === "hourly" ? "hourly" : "per_shift", rate: Number(now.fold_pay_rate) || 0 };
  }
  if ((now.pay_type !== "hourly" && now.pay_type !== "per_shift") || !set(now.pay_rate)) return null;
  return { type: now.pay_type, rate: Number(now.pay_rate) || 0 };
}

// ---------- Amounts ----------

/** What a seller gets for one stall slot; null = the owner has not set a pay, so the amount is typed. */
export function sellerAmount(defaults: PayDefaults, employeeId: string, start: string, end: string): number | null {
  const pay = sellerPayFor(defaults, employeeId);
  if (!pay) return null;
  return round2(pay.type === "hourly" ? shiftHours({ start_time: start, end_time: end }) * pay.rate : pay.rate);
}

/**
 * Only a person's total is saved, so it is divided between their budget slots:
 * a slot with a known pay (`known`) shows that pay, and the rest goes to the
 * typed ones (null). When the total doesn't fit that, it is divided by the
 * known pay. The parts always sum to exactly the total.
 */
export function splitSaved(total: number, known: (number | null)[]): number[] {
  const cents = Math.round(total * 100);
  const base = known.map((k) => (k === null ? 0 : Math.round(k * 100)));
  const sum = base.reduce((a, b) => a + b, 0);
  const divide = (amount: number, weights: number[]) => {
    const all = weights.reduce((a, b) => a + b, 0);
    let seen = 0;
    let given = 0;
    return weights.map((w) => {
      seen += w;
      const part = Math.round((amount * seen) / all) - given;
      given += part;
      return part;
    });
  };
  const typed = known.map((k) => (k === null ? 1 : 0));
  let parts: number[];
  if (known.length === 0) return [];
  if (cents >= sum && typed.some(Boolean)) {
    const rest = divide(cents - sum, typed);
    parts = base.map((b, i) => b + rest[i]);
  } else {
    parts = divide(cents, sum > 0 ? base : known.map(() => 1));
  }
  return parts.map((p) => p / 100);
}

/** Reads the saved parts; anything unclear is dropped (the total alone is then divided by splitSaved). */
export function parseParts(raw: unknown): SavedParts {
  const out: SavedParts = {};
  if (!raw || typeof raw !== "object") return out;
  const valid = (v: unknown) => Boolean(v) && typeof v === "object" && Object.values(v as object).every((n) => typeof n === "number" && n >= 0);
  for (const [id, stages] of Object.entries(raw)) {
    if (Array.isArray(stages) && stages.length > 0 && stages.every(valid)) out[id] = stages as Record<string, number>[];
  }
  return out;
}

const OTHER = "other";
const sameParts = (a: Record<string, number>, b: Record<string, number>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, n]) => b[k] === n);
const sumOf = (o: Record<string, number>) => round2(Object.values(o).reduce((a, b) => a + b, 0));

/** What each person's budget money is for: by slot key, and "other" for no slot. The parts sum to the saved amount. */
function moneyParts(s: WeekPlanState, slots: SavedSlot[]): Map<string, Record<string, number>> {
  const mine = new Map<string, SavedSlot[]>();
  for (const x of slots) {
    if (x.employeeId && (x.kind === "stall" || x.kind === "courier")) mine.set(x.employeeId, [...(mine.get(x.employeeId) ?? []), x]);
  }
  const known = (x: SavedSlot) => (x.kind === "stall" ? sellerAmount(s.defaults, x.employeeId!, x.start!, x.end!) : null);
  const out = new Map<string, Record<string, number>>();
  for (const id of new Set([...mine.keys(), ...s.allocations.keys()])) {
    const total = s.allocations.get(id) ?? 0;
    const have = mine.get(id) ?? [];
    const parts: Record<string, number> = {};
    const saved = s.parts[id]?.find((p) => sumOf(p) === total);
    if (saved) {
      for (const x of have) if (x.key in saved) parts[x.key] = saved[x.key];
      if (saved[OTHER]) parts[OTHER] = saved[OTHER];
      // Money of a place they no longer have: to a place that has none yet, or to no place.
      const rest = round2(total - sumOf(parts));
      const open = have.filter((x) => !(x.key in parts));
      if (open.length) splitSaved(rest, open.map(known)).forEach((n, i) => (parts[open[i].key] = n));
      else if (rest > 0) parts[OTHER] = round2((parts[OTHER] ?? 0) + rest);
      out.set(id, parts);
      continue;
    }
    out.set(id, have.length ? Object.fromEntries(splitSaved(total, have.map(known)).map((n, i) => [have[i].key, n])) : total > 0 ? { [OTHER]: total } : {});
  }
  return out;
}

/** What each pickup and folding pays, as in the payroll; one person's shifts are rounded together there, so the parts sum to that. */
function rateAmounts(s: WeekPlanState, slots: SavedSlot[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of s.employees) {
    const mine = slots.filter((x) => x.shift && x.employeeId === e.id && (x.kind === "supply" || x.kind === "fold"));
    const now = employeeForWeek(e, s.ctx, s.weekStart);
    let before = 0;
    mine.forEach((x, i) => {
      // No budget and no weekly pay: only what the shifts themselves pay.
      const all = computeEarnings(now, mine.slice(0, i + 1).map((y) => y.shift!), 0, 0, 0).amount;
      out.set(x.key, round2(all - before));
      before = all;
    });
  }
  return out;
}

/** The part of the budget nobody got yet. */
const unsplitOf = (s: WeekPlanState) => {
  let given = 0;
  s.allocations.forEach((n) => (given += n));
  return s.budget === null ? 0 : round2(Math.max(0, s.budget - given));
};

/** The week as the screen shows it. `keep`: see savedSlots. */
export function buildWeekPlan(s: WeekPlanState, keep: string[] = []): WeekPlan {
  const saved = savedSlots(s, keep);
  const parts = moneyParts(s, saved);
  const rated = rateAmounts(s, saved);
  const names = new Map(s.employees.map((e) => [e.id, e.full_name]));
  const skip = (id: string, part: string) => s.exclusions.has(exclusionKey(s.weekStart, id, part));

  const elsewherePeople: NonNullable<WeekPlan["elsewherePeople"]> = [];
  parts.forEach((p, id) => {
    if (p[OTHER] > 0 && !skip(id, "base")) elsewherePeople.push({ id, name: names.get(id) ?? "עובד", amount: p[OTHER] });
  });

  const kinds = kindsByPerson(s);
  const byName = (a: { full_name: string }, b: { full_name: string }) => a.full_name.localeCompare(b.full_name, "he");
  const fixed: WeekPlan["fixed"] = [];
  for (const e of [...s.employees].sort(byName)) {
    const amount = weeklyResponsibilityPay(employeeForWeek(e, s.ctx, s.weekStart));
    if (amount <= 0 || skip(e.id, "responsibility")) continue;
    const role = PAID_RESPONSIBILITIES.find((r) => rolesOf(e).includes(r));
    fixed.push({ id: e.id, name: e.full_name, label: role ? ROLE_LABELS[role as StaffRole] : "", amount });
  }

  const plan: WeekPlan = {
    weekStart: s.weekStart,
    weekEnd: addDays(s.weekStart, 6),
    friday: fridayOf(s),
    isCurrentWeek: s.weekStart === s.currentWeekStart,
    closed: s.closed,
    slots: saved.map(({ shift: _shift, ...x }) => ({
      ...x,
      amount: (x.kind === "stall" || x.kind === "courier" ? x.employeeId && parts.get(x.employeeId)?.[x.key] : rated.get(x.key)) || 0,
    })),
    people: s.employees
      .filter(isActive)
      .sort(byName)
      .map((e) => ({
        id: e.id,
        name: e.full_name,
        kinds: kinds.get(e.id) ?? [],
        seller: sellerPayFor(s.defaults, e.id),
        courier: courierPayFor(s.defaults, e.id),
        supply: ratePay(s, e, "supply"),
        fold: ratePay(s, e, "fold"),
      })),
    fixed,
    elsewhere: round2(elsewherePeople.reduce((a, x) => a + x.amount, 0)),
    elsewherePeople,
    unsplit: unsplitOf(s),
    closedAt: s.closedAt ?? {},
    skipped: s.employees.filter((e) => skip(e.id, "base")).map((e) => e.id),
  };
  // The whole week by the payroll itself, so what is missing here is never a guess.
  const lines = computePayroll(s.employees, s.shifts, new Map(), undefined, { weekStart: s.weekStart, amount: s.budget, allocations: s.allocations }, s.ctx, s.weekStart);
  plan.notIncluded = round2(sumPayroll(applyPayExclusions(lines, s.weekStart, s.exclusions, s.ctx.entries)) - weekPlanTotal(plan));
  return plan;
}

// ---------- Saving ----------

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const KEY = /^(?:stall:([^:]+)|(supply|fold)):([^:]+)$/;
const CHANGED = "השתנה בינתיים במקום אחר, אז השינוי כאן לא נשמר";

type Row = { key: string; kind: WeekPlanKind; stallId: string | null; label: string; employeeId: string | null; start: string; end: string };

const overlap = (a: Row, b: Row) =>
  a.kind === "stall" &&
  b.kind === "stall" &&
  a.key !== b.key &&
  a.employeeId !== null &&
  a.employeeId === b.employeeId &&
  timeToMinutes(a.start) < timeToMinutes(b.end) &&
  timeToMinutes(b.start) < timeToMinutes(a.end);

/**
 * Checks a save and lists the writes it needs, in order. Only the rows in it
 * change; everyone else keeps their shift and their money. The amounts are
 * always worked out as totals, never added to what is there, so the same save
 * sent again finds nothing to do.
 */
export function planWeekSave(s: WeekPlanState, save: WeekPlanSave): WeekPlanDecision {
  const no = (error: string, status: 400 | 409 = 400): WeekPlanDecision => ({ ok: false, status, error });
  if (s.closed) return no("השבוע הזה כבר נסגר", 409);
  if (s.weekStart < s.currentWeekStart) return no("השבוע הזה כבר עבר. אפשר לשנות רק מהשבוע הנוכחי והלאה.", 409);
  if (new Set(save.slots.map((x) => x.key)).size !== save.slots.length) return no("אותו מקום מופיע פעמיים. רעננו את הדף ונסו שוב.");

  const saved = savedSlots(s);
  const now = new Map(saved.map((x) => [x.key, x]));
  const money = moneyParts(s, saved);
  const amountNow = (key: string, id: string | null) => (id && money.get(id)?.[key]) || 0;
  const names = new Map(s.employees.map((e) => [e.id, e.full_name]));
  const kinds = kindsByPerson(s);

  // ----- Row by row: is it still what the owner saw, and is it allowed -----
  const rejected: { key: string; error: string }[] = [];
  const accepted = new Map<string, { row: Row; amount: number | null; restore: boolean; keepAmount: boolean }>();
  for (const x of save.slots) {
    const reject = (error: string) => void rejected.push({ key: x.key, error });
    const m = KEY.exec(x.key);
    const kind: WeekPlanKind | null = x.key === "courier" ? "courier" : m ? (m[1] ? "stall" : (m[2] as ShiftKind)) : null;
    const stall = m?.[1] ? s.stalls.find((y) => y.id === m[1]) : undefined;
    if (!kind || (kind === "stall" && !stall)) {
      reject("אחד המקומות לא מוכר. רעננו את הדף.");
      continue;
    }
    if (stall && !stall.is_active) {
      reject(`הדוכן ${stall.name} לא פעיל`);
      continue;
    }
    const stallId = stall?.id ?? null;
    const there = now.get(x.key);
    const label = there?.label ?? stall?.name ?? LABELS[kind as "supply"];
    // Nobody there now: never was, removed by someone else, or moved to another place.
    const cur = there ?? { employeeId: null, start: null, end: null };
    const timed = kind !== "courier";
    const isNow = (v: { employeeId: string | null; start: string | null; end: string | null }) =>
      v.employeeId === cur.employeeId && (!timed || v.employeeId === null || (v.start === cur.start && v.end === cur.end));
    /** The same person as before the change (not only by now: that may be this save itself, half done). */
    const same = x.employeeId !== null && x.employeeId === cur.employeeId && x.employeeId === x.base.employeeId;
    const curAmount = amountNow(x.key, cur.employeeId);
    /** The amount was typed, and not only sent along. */
    const typed = x.amount !== null && x.amount !== x.base.amount;
    const rated = kind === "stall" && x.employeeId !== null && sellerPayFor(s.defaults, x.employeeId) !== null;
    const moneyMoved = same && typed && !rated && !x.restore && curAmount !== x.base.amount && curAmount !== x.amount;
    const filled = !there?.employeeId && x.employeeId !== null && x.placeEmpty === true && saved.some((y) => y.employeeId && y.kind === kind && y.stallId === stallId);
    if ((!isNow(x) && !isNow(x.base)) || moneyMoved || filled) {
      reject(`${label}: ${CHANGED}`);
      continue;
    }
    if (m && !there && s.shifts.some((y) => y.id === m[3])) {
      reject(`${label}: ${CHANGED}`);
      continue;
    }
    if (x.employeeId) {
      const name = names.get(x.employeeId);
      const can = kinds.get(x.employeeId);
      const error = !name
        ? `${label}: העובד שנבחר לא נמצא`
        : !can
          ? `${label}: ${name} לא פעיל במערכת`
          : !can.includes(kind)
            ? `${name} לא מוגדר לעבודה הזאת: ${label}`
            : timed && (!x.start || !x.end || !HHMM.test(x.start) || !HHMM.test(x.end))
              ? `כתבו שעת התחלה וסיום: ${label}`
              : timed && x.end! <= x.start!
                ? `שעת הסיום חייבת להיות אחרי שעת ההתחלה: ${label}`
                : x.amount !== null && (!Number.isFinite(x.amount) || x.amount < 0)
                  ? `הסכום לא תקין: ${label}`
                  : null;
      if (error) {
        reject(error);
        continue;
      }
    }
    accepted.set(x.key, {
      row: { key: x.key, kind, stallId, label, employeeId: x.employeeId, start: x.start ?? "", end: x.end ?? "" },
      amount: x.amount,
      restore: x.restore === true && x.amount !== null,
      keepAmount: same && !typed,
    });
  }

  /** The week as it will be. */
  const final = () => {
    const rows: Row[] = saved.filter((x) => !accepted.has(x.key)).map((x) => ({ ...x, start: x.start ?? "", end: x.end ?? "" }));
    accepted.forEach((x) => rows.push(x.row));
    return rows;
  };
  // Leaving out one row can make another one clash with who stays there, so again until it is quiet.
  for (let again = true; again; ) {
    again = false;
    const rows = final();
    for (const [key, { row }] of accepted) {
      const other = rows.find((y) => overlap(row, y));
      if (!other) continue;
      const where = other.stallId === row.stallId ? `פעמיים בדוכן ${row.label}` : `בשני דוכנים (${row.label}, ${other.label})`;
      rejected.push({ key, error: `יש חפיפה: ${names.get(row.employeeId!)} ${where} באותן שעות. שנו את השעות או בחרו מוכר אחר.` });
      accepted.delete(key);
      again = true;
      break;
    }
  }
  if (accepted.size === 0 && !save.reprice && !save.removeElsewhere?.length) return { ok: true, steps: [], rejected };

  // ----- Shifts -----
  const updates: Extract<WeekPlanStep, { type: "updateShift" }>[] = [];
  const inserts: PlanShift[] = [];
  const deletes: string[] = [];
  let courier = s.courierId;
  accepted.forEach(({ row }) => {
    if (row.kind === "courier") {
      courier = row.employeeId;
      return;
    }
    const shift = now.get(row.key)?.shift ?? null;
    if (!row.employeeId) {
      if (shift) deletes.push(shift.id);
    } else if (!shift) {
      const id = KEY.exec(row.key)![3];
      inserts.push({ id, work_date: fridayOf(s), start_time: row.start, end_time: row.end, shift_type: row.kind, stall_id: row.stallId, employee_id: row.employeeId });
    } else if (shift.employee_id !== row.employeeId || hhmm(shift.start_time) !== row.start || hhmm(shift.end_time) !== row.end) {
      updates.push({ type: "updateShift", id: shift.id, employee_id: row.employeeId, start_time: row.start, end_time: row.end });
    }
  });

  // ----- Money: everyone's parts as they are, and then what changed -----
  const next = new Map(Array.from(money, ([id, p]) => [id, { ...p }]));
  const set = (id: string, key: string, amount: number) => next.set(id, { ...next.get(id), [key]: round2(amount) });
  accepted.forEach(({ row }) => {
    const before = now.get(row.key)?.employeeId;
    if (before) delete next.get(before)?.[row.key];
  });
  accepted.forEach(({ row, amount, restore, keepAmount }) => {
    if (!row.employeeId || (row.kind !== "stall" && row.kind !== "courier")) return;
    const rate = row.kind === "stall" ? sellerAmount(s.defaults, row.employeeId, row.start, row.end) : null;
    // No pay known: what they have stays. Unknown is never turned into 0.
    const kept = keepAmount ? amountNow(row.key, row.employeeId) : null;
    const normal = row.kind === "courier" ? courierPayFor(s.defaults, row.employeeId) : null;
    set(row.employeeId, row.key, restore ? amount! : rate ?? kept ?? amount ?? normal ?? 0);
  });
  if (save.reprice) {
    for (const x of final()) {
      if (x.kind !== "stall" || !x.employeeId || accepted.get(x.key)?.restore) continue;
      const rate = sellerAmount(s.defaults, x.employeeId, x.start, x.end);
      if (rate !== null) set(x.employeeId, x.key, rate);
    }
  }
  for (const id of save.removeElsewhere ?? []) delete next.get(id)?.[OTHER];

  let total = 0;
  const dropped: string[] = [];
  const less: { employee_id: string; amount: number }[] = [];
  const more: { employee_id: string; amount: number }[] = [];
  const parts: SavedParts = { ...s.parts };
  let partsChanged = false;
  next.forEach((p, id) => {
    const was = s.allocations.get(id) ?? 0;
    const amount = sumOf(p);
    total = round2(total + amount);
    // First down to what stays in the same place, and up again once the shifts
    // moved: stopped midway, money of the old place is never counted as extra.
    const old = money.get(id) ?? {};
    const low = Object.fromEntries(Object.entries(p).flatMap(([k, n]) => (k in old ? [[k, Math.min(n, old[k])]] : [])));
    const first = sumOf(low);
    if (first < was) {
      if (first === 0) dropped.push(id);
      else less.push({ employee_id: id, amount: first });
    }
    if (amount > first) more.push({ employee_id: id, amount });
    // The parts are kept for whoever has more than one, and corrected once they were kept.
    const kept = s.parts[id];
    const moved = amount !== was || !sameParts(p, old);
    if (moved && (Object.keys(p).length > 1 || kept) && !(kept && sameParts(p, kept[0]))) {
      parts[id] = [p, low, old];
      partsChanged = true;
    }
  });

  // ----- The order -----
  // Money goes down before anyone is replaced, and up only after they are in
  // place and the budget covers it; removing comes last. Stopped after any
  // step, the same save finishes the job.
  const steps: WeekPlanStep[] = [];
  if (partsChanged) steps.push({ type: "saveParts", parts });
  if (dropped.length) steps.push({ type: "dropAllocations", employeeIds: dropped });
  if (less.length) steps.push({ type: "saveAllocations", rows: less });
  steps.push(...updates);
  if (inserts.length) steps.push({ type: "insertShifts", rows: inserts });
  if (courier && courier !== s.courierId) steps.push({ type: "setCourier", employeeId: courier });
  const removals: WeekPlanStep[] = [];
  if (!courier && s.courierId) removals.push({ type: "clearCourier" });
  if (deletes.length) removals.push({ type: "deleteShifts", ids: deletes });
  // A budget of 0 is written too (a week without one would get last week's), but
  // never for a week where nothing was done.
  const nothing = steps.length === 0 && removals.length === 0 && total === 0;
  if (s.budget === null ? !nothing : total > s.budget) steps.push({ type: "setBudget", amount: total });
  if (more.length) steps.push({ type: "saveAllocations", rows: more });
  if (s.budget !== null && total < s.budget) steps.push({ type: "setBudget", amount: total });
  steps.push(...removals);
  return { ok: true, steps, rejected };
}

const BUSY = "עוד מישהו משנה את השבוע עכשיו. נסו שוב בעוד רגע.";

export type WeekSaved =
  | { ok: true; state: WeekPlanState; rejected: { key: string; error: string }[]; unsplitRemoved: number }
  | { ok: false; status: 400 | 409; error: string; /** Left out when nothing about the week itself is wrong. */ state?: WeekPlanState };

/**
 * Runs a save. One save writes at a time (io.lock), so two phones can't both
 * add the same shift. After writing, the week is read again and anything that
 * is still not right is fixed, e.g. a budget the ops manager's screen changed
 * at the same moment. A save with nothing to change writes nothing.
 */
export async function runWeekSave(
  save: WeekPlanSave,
  io: {
    /** Reads the week; with `known`, only what a save changes has to be read again. */
    load: (known?: WeekPlanState) => Promise<WeekPlanState>;
    /** Waits for its turn; null = it didn't come. `waited`: another save may have written since the last read. */
    lock: () => Promise<{ waited: boolean; release: () => Promise<void> } | null>;
    /** Runs one step; throws when it fails. */
    run: (step: WeekPlanStep) => Promise<void>;
    /** A last check before the first write; returns a Hebrew error or null. */
    before?: (steps: WeekPlanStep[]) => Promise<string | null>;
  },
): Promise<WeekSaved> {
  let state = await io.load();
  let plan = planWeekSave(state, save);
  if (!plan.ok) return { ...plan, state };
  if (plan.steps.length === 0) return { ok: true, state, rejected: plan.rejected, unsplitRemoved: 0 };
  const lock = await io.lock();
  if (!lock) return { ok: false, status: 409, error: BUSY };
  try {
    if (lock.waited) {
      state = await io.load(state);
      plan = planWeekSave(state, save);
      if (!plan.ok) return { ...plan, state };
    }
    const error = await io.before?.(plan.steps);
    if (error) return { ok: false, status: 409, error };
    const unsplit = plan.steps.length ? unsplitOf(state) : 0;
    for (let round = 0; round < 3 && plan.steps.length > 0; round++) {
      for (const step of plan.steps) await io.run(step);
      state = await io.load(state);
      plan = planWeekSave(state, save);
      if (!plan.ok) return { ...plan, state };
    }
    if (plan.steps.length > 0) return { ok: false, status: 409, error: BUSY };
    return { ok: true, state, rejected: plan.rejected, unsplitRemoved: Math.max(0, round2(unsplit - unsplitOf(state))) };
  } finally {
    await lock.release();
  }
}
