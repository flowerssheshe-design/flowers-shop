// Pure: what the "ניהול השבוע" screen shows. The server's plan with the owner's
// edits on top until they are saved: who, hours, the live amount of every slot,
// what needs fixing, what to send, and the ring of who costs what. The server
// computes the final amounts.

import type { WeekPlan, WeekPlanConflict, WeekPlanKind, WeekPlanPerson, WeekPlanSave, WeekPlanSaveRow, WeekPlanSlot, WeekPlanValue } from "./week-plan-types";

/** Only what the owner touched and is not saved yet; everything else keeps following the server's plan. */
export type SlotEdit = {
  employeeId?: string | null;
  start?: string;
  end?: string;
  amount?: string;
  /** The row itself, when the plan no longer has it (undo of a removal after it was saved). */
  slot?: WeekPlanSlot;
  /** Undo: what was paid for exactly this person and these hours, also if the rate gives something else. */
  keep?: { employeeId: string; start: string; end: string; amount: number };
};
export type PlanEdits = Record<string, SlotEdit>;

export type SlotPay =
  /** From the person's pay: hours × rate, or one amount per shift. */
  | { mode: "computed"; type: "hourly" | "per_shift"; rate: number; hours: number }
  /** Typed by the owner (the courier, a seller with no pay set). */
  | { mode: "typed"; text: string }
  /** Pickup / folding with no pay set. */
  | { mode: "unset" }
  /** The amount as saved (read-only weeks), or nobody is chosen. */
  | { mode: "plain" };

export type SlotView = {
  slot: WeekPlanSlot;
  person: WeekPlanPerson | null;
  employeeId: string | null;
  start: string;
  end: string;
  pay: SlotPay;
  amount: number;
  timeError: string | null;
  /** The same person at two stalls at the same time: the other stall's name. */
  overlapWith: string | null;
  /** A stall with nobody at all (an extra seller's empty place is fine). */
  missing: boolean;
  /** The amount is not what the pay gives now. */
  outdated?: boolean;
  /** Paid by the hour, and the stall didn't close yet (or closed at another hour): the amount is a forecast. */
  forecast?: boolean;
  /** The stall really closed at another hour than planned: until when, and what that pays. */
  actual?: { end: string; amount: number } | null;
};

export type PlanView = {
  slots: SlotView[];
  /** The saved money of a seller is not what the pay gives now. It stays until the owner asks to update. */
  outdated: boolean;
  /** What needs fixing before a row can be saved, or null. */
  problem: string | null;
  /** The total may still change with the real hours. */
  forecast: boolean;
};

/** The hours a new assignment starts with, as in the ops manager's "שיבוץ". */
export const DEFAULT_HOURS: Record<Exclude<WeekPlanKind, "courier">, { start: string; end: string }> = {
  stall: { start: "09:00", end: "14:00" },
  supply: { start: "07:00", end: "09:00" },
  fold: { start: "14:00", end: "16:00" },
};

const KIND_ORDER: WeekPlanKind[] = ["stall", "supply", "fold", "courier"];

const isBudget = (kind: WeekPlanKind) => kind === "stall" || kind === "courier";

const round2 = (n: number) => Math.round(n * 100) / 100;

function minutes(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Hours between two times; null when one is missing or the end is not after the start. */
export function hoursBetween(start: string, end: string): number | null {
  const a = minutes(start);
  const b = minutes(end);
  return a === null || b === null || b <= a ? null : (b - a) / 60;
}

/** What may stay in an amount field while typing: digits and up to 2 decimals. */
export function cleanAmount(text: string): string {
  const [whole, ...rest] = text.replace(/,/g, ".").replace(/[^\d.]/g, "").split(".");
  return rest.length > 0 ? `${whole.slice(0, 5)}.${rest.join("").slice(0, 2)}` : whole.slice(0, 5);
}

const savedText = (slot: WeekPlanSlot) => (slot.amount > 0 ? String(slot.amount) : "");
const toAmount = (text: string) => round2(Number(text) || 0);

const canDo = (p: WeekPlanPerson | undefined, kind: WeekPlanKind) => Boolean(p?.kinds.includes(kind));

const chosen = (edits: PlanEdits, slot: WeekPlanSlot): string | null => {
  const edited = edits[slot.key]?.employeeId;
  return edited === undefined ? slot.employeeId : edited;
};

/**
 * Choose who fills a slot. The typed amount belongs to the person, so it goes
 * with them. The pickup person also folds until someone else is chosen to (as
 * in the ops manager's screen).
 */
export function pickPerson(plan: WeekPlan, edits: PlanEdits, slot: WeekPlanSlot, employeeId: string | null): PlanEdits {
  const set = (e: PlanEdits, key: string): PlanEdits => {
    const { amount: _dropped, keep: _kept, ...rest } = e[key] ?? {};
    return { ...e, [key]: { ...rest, employeeId } };
  };
  const next = set(edits, slot.key);
  if (slot.kind !== "supply") return next;
  // Two pickups or two folders are set apart already, so nothing follows.
  const only = (kind: WeekPlanKind) => {
    const all = plan.slots.filter((s) => s.kind === kind);
    return all.length === 1 ? all[0] : null;
  };
  const fold = only("fold");
  if (!fold || !only("supply")) return next;
  const folder = chosen(edits, fold);
  const together = !folder || folder === chosen(edits, slot);
  const able = !employeeId || canDo(plan.people.find((p) => p.id === employeeId), "fold");
  return together && able ? set(next, fold.key) : next;
}

function viewSlot(plan: WeekPlan, edits: PlanEdits, slot: WeekPlanSlot, readOnly: boolean): SlotView {
  const edit = readOnly ? {} : edits[slot.key] ?? {};
  const employeeId = readOnly ? slot.employeeId : chosen(edits, slot);
  const person = plan.people.find((p) => p.id === employeeId) ?? null;
  const fallback = slot.kind === "courier" ? { start: "", end: "" } : DEFAULT_HOURS[slot.kind];
  const start = edit.start ?? slot.start?.slice(0, 5) ?? fallback.start;
  const end = edit.end ?? slot.end?.slice(0, 5) ?? fallback.end;
  const same = employeeId === slot.employeeId;
  const base = { slot, person, employeeId, start, end, overlapWith: null, missing: false };

  if (readOnly || !employeeId) {
    return { ...base, pay: { mode: "plain" }, amount: readOnly ? slot.amount : 0, timeError: null };
  }

  const hours = slot.kind === "courier" ? 0 : hoursBetween(start, end);
  const timeError =
    hours !== null ? null : !start || !end ? "צריך לבחור משעה עד שעה" : "שעת הסיום צריכה להיות אחרי שעת ההתחלה";
  const rate = slot.kind === "stall" ? person?.seller : slot.kind === "supply" ? person?.supply : slot.kind === "fold" ? person?.fold : null;

  let pay: SlotPay;
  let amount: number;
  let outdated = false;
  if (rate) {
    pay = { mode: "computed", type: rate.type, rate: rate.rate, hours: hours ?? 0 };
    amount = rate.type === "hourly" ? round2((hours ?? 0) * rate.rate) : round2(rate.rate);
    const untouched = same && start === slot.start?.slice(0, 5) && end === slot.end?.slice(0, 5);
    const k = edit.keep;
    const undone = k?.employeeId === employeeId && k.start === start && k.end === end;
    // Only what the owner changes gets a new amount.
    if (undone || untouched) {
      const saved = undone ? k.amount : slot.amount;
      outdated = slot.kind === "stall" && Math.abs(saved - amount) > 0.011;
      amount = saved;
    }
  } else if (slot.kind === "stall" || slot.kind === "courier") {
    const starting = slot.kind === "courier" && person?.courier ? String(person.courier) : "";
    const text = edit.amount ?? (same ? savedText(slot) : starting);
    pay = { mode: "typed", text };
    amount = toAmount(text);
  } else {
    pay = { mode: "unset" };
    amount = 0;
  }
  return { ...base, pay, amount, timeError, outdated };
}

/** The plan's rows, with those that only an edit still holds. They stand in for the empty place. */
function rowsOf(plan: WeekPlan, edits: PlanEdits): WeekPlanSlot[] {
  const have = new Set(plan.slots.map((s) => s.key));
  const back = Object.entries(edits).flatMap(([key, e]) => (e.slot && !have.has(key) && e.employeeId ? [e.slot] : []));
  const taken = (s: WeekPlanSlot) =>
    s.kind !== "courier" && !s.employeeId && !edits[s.key]?.employeeId && back.some((b) => b.kind === s.kind && b.stallId === s.stallId);
  return [...plan.slots.filter((s) => !taken(s)), ...back];
}

/** Less than this from the planned hour is not worth a change. */
const SAME_HOUR_MIN = 10;

/**
 * The real closing hour of the stall, for whoever is there until the end. Only
 * the end: a seller who opened the stall late in the app may have been there on
 * time. Rounded to 5 minutes. Null when it is about what was planned.
 */
function actualEnd(plan: WeekPlan, s: SlotView, slots: SlotView[]): string | null {
  const closed = s.slot.stallId ? plan.closedAt?.[s.slot.stallId] : undefined;
  const at = closed ? minutes(closed) : null;
  if (at === null || slots.some((o) => o.slot.stallId === s.slot.stallId && o.employeeId && !o.timeError && o.end > s.end)) return null;
  const round = Math.round(at / 5) * 5;
  const planned = minutes(s.end);
  if (planned === null || Math.abs(round - planned) < SAME_HOUR_MIN) return null;
  const end = `${String(Math.floor(round / 60)).padStart(2, "0")}:${String(round % 60).padStart(2, "0")}`;
  return hoursBetween(s.start, end) === null ? null : end;
}

/** Every row with another real hour gets it. */
export function takeActual(view: PlanView, edits: PlanEdits, only?: string): PlanEdits {
  const next = { ...edits };
  for (const s of view.slots) if (s.actual && (!only || only === s.slot.key)) next[s.slot.key] = { ...next[s.slot.key], end: s.actual.end };
  return next;
}

export function viewPlan(plan: WeekPlan, edits: PlanEdits, readOnly: boolean): PlanView {
  const slots = (readOnly ? [...plan.slots] : rowsOf(plan, edits))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    .map((s) => viewSlot(plan, edits, s, readOnly));
  const staffed = new Set(slots.filter((s) => s.employeeId).map((s) => s.slot.stallId));
  for (const s of slots) s.missing = s.slot.kind === "stall" && !staffed.has(s.slot.stallId);
  if (readOnly) return { slots, outdated: false, problem: null, forecast: false };

  const stalls = slots.filter((s) => s.slot.kind === "stall" && s.employeeId && !s.timeError);
  for (const s of stalls) {
    const other = stalls.find((o) => o !== s && o.employeeId === s.employeeId && s.start < o.end && o.start < s.end);
    s.overlapWith = other?.slot.label ?? null;
  }

  const outdated = slots.some((s) => s.outdated);
  const problem = slots.some((s) => s.overlapWith !== null)
    ? "אותו עובד בשני דוכנים"
    : slots.some((s) => s.timeError)
      ? "יש שעות לתקן"
      : null;
  for (const s of slots) {
    if (s.slot.kind !== "stall" || s.pay.mode !== "computed" || s.pay.type !== "hourly" || s.timeError) continue;
    const end = actualEnd(plan, s, slots);
    s.actual = end ? { end, amount: round2((hoursBetween(s.start, end) ?? 0) * s.pay.rate) } : null;
    s.forecast = end !== null || !plan.closedAt?.[s.slot.stallId ?? ""];
  }
  return { slots, outdated, problem, forecast: slots.some((s) => s.forecast) };
}

/**
 * "עלות השבוע": the same number as on the pay page, except plan.notIncluded.
 * With `view`, by what is on the screen now. It has the sellers, the courier,
 * the pickup and folding of Friday, the fixed weekly pay, budget money of
 * people without a slot, and the budget nobody got yet. It leaves out bonuses,
 * pay per order and a pickup on another day. Pay marked ✗ is not counted.
 */
export function weekPlanTotal(plan: WeekPlan, view?: PlanView): number {
  const slots = (view?.slots ?? plan.slots).filter((s) => s.employeeId && !plan.skipped?.includes(s.employeeId)).reduce((a, s) => a + s.amount, 0);
  return round2(slots + plan.fixed.reduce((a, f) => a + f.amount, 0) + plan.elsewhere + (plan.unsplit ?? 0));
}

// ---------- Saving ----------

/** The last good values of each row, for a row that is wrong right now. */
export type GoodRows = Record<string, WeekPlanValue & { restore?: boolean }>;

const isBad = (s: SlotView) => s.timeError !== null || s.overlapWith !== null;

/** What a row says, with the amount as saved. */
function savedOf(slot: WeekPlanSlot): WeekPlanValue {
  const timed = slot.employeeId !== null && slot.kind !== "courier";
  return {
    employeeId: slot.employeeId,
    start: timed ? slot.start?.slice(0, 5) ?? null : null,
    end: timed ? slot.end?.slice(0, 5) ?? null : null,
    amount: slot.employeeId !== null && isBudget(slot.kind) ? slot.amount : null,
  };
}

/** Someone is at this place (a stall, the pickup, the folding) in the saved week. */
const isFilled = (plan: WeekPlan, slot: WeekPlanSlot) => plan.slots.some((s) => s.kind === slot.kind && s.stallId === slot.stallId && s.employeeId !== null);

/** The same place in the week: who and when. */
const samePlace = (a: WeekPlanValue, b: WeekPlanValue) => a.employeeId === b.employeeId && a.start === b.start && a.end === b.end;
/** …and the same money. null = by the person's pay, which is no change of its own. */
const sameValue = (a: WeekPlanValue, b: WeekPlanValue) => samePlace(a, b) && (a.amount === null || b.amount === null || a.amount === b.amount);

/** What a row is going to be. An amount only when it was typed, or brought back by undo and not what the rate gives. */
function valueOf(s: SlotView): GoodRows[string] {
  const timed = s.employeeId !== null && s.slot.kind !== "courier";
  const place = { employeeId: s.employeeId, start: timed ? s.start : null, end: timed ? s.end : null };
  if (s.pay.mode === "typed") return { ...place, amount: s.amount };
  const was = savedOf(s.slot);
  const back = s.outdated === true && !(samePlace({ ...place, amount: null }, was) && s.amount === was.amount);
  return back ? { ...place, amount: s.amount, restore: true } : { ...place, amount: null };
}

/** Taken before every edit: a row that is fine now is the one to go back to. */
export function rememberGood(view: PlanView, good: GoodRows): GoodRows {
  const next = { ...good };
  for (const s of view.slots) if (!isBad(s)) next[s.slot.key] = valueOf(s);
  return next;
}

/**
 * What is sent: only the rows that changed, each with what it was before, so
 * the server sees if someone else changed it too. A wrong row goes with its
 * last good values. null when nothing would change, unless `reprice` ("לעדכן
 * סכומים"): every seller by the pay that is set now. `off`: people to take
 * the money without a slot from.
 */
export function toSave(plan: WeekPlan, edits: PlanEdits, good: GoodRows, reprice = false, off: string[] = []): WeekPlanSave | null {
  let rows = viewPlan(plan, edits, false).slots.map((s) => {
    const base = savedOf(s.slot);
    const value: GoodRows[string] = isBad(s) ? good[s.slot.key] ?? base : valueOf(s);
    return { slot: s.slot, base, value, changed: !sameValue(value, base) };
  });
  // Never one person at two stalls at once: a changed row that clashes goes back to what is saved.
  for (let i = 0; i < rows.length; i++) {
    const stalls = rows.filter((r) => r.slot.kind === "stall" && r.value.employeeId);
    const clashes = (a: (typeof rows)[number]) =>
      stalls.some((b) => b !== a && b.value.employeeId === a.value.employeeId && a.value.start! < b.value.end! && b.value.start! < a.value.end!);
    const bad = new Set(stalls.filter((r) => r.changed && clashes(r)));
    if (bad.size === 0) break;
    rows = rows.map((r) => (bad.has(r) ? { ...r, value: r.base, changed: false } : r));
  }
  const slots = rows
    .filter((r) => r.changed)
    .map((r): WeekPlanSaveRow => ({
      key: r.slot.key,
      ...r.value,
      base: r.base,
      ...(r.slot.kind !== "courier" && !r.base.employeeId && !isFilled(plan, r.slot) ? { placeEmpty: true } : {}),
    }));
  const removeElsewhere = off.filter((id) => plan.elsewherePeople?.some((x) => x.id === id));
  if (slots.length === 0 && !reprice && removeElsewhere.length === 0) return null;
  return { week: plan.weekStart, slots, ...(reprice ? { reprice } : {}), ...(removeElsewhere.length ? { removeElsewhere } : {}) };
}

/**
 * The edits left once the server has `sent`: a row touched since, or wrong
 * right now, or not saved as it looks (it clashed), stays as typed. `tidy` = nobody is typing, so "12." may become "12".
 */
export function editsLeft(plan: WeekPlan, edits: PlanEdits, sent: PlanEdits, tidy = false): PlanEdits {
  const left: PlanEdits = {};
  const view = viewPlan(plan, edits, false);
  for (const [key, edit] of Object.entries(edits)) {
    const s = view.slots.find((x) => x.slot.key === key);
    if (!s) continue;
    if (edit !== sent[key] || isBad(s) || !samePlace(valueOf(s), savedOf(s.slot))) left[key] = edit;
    else if (!tidy && edit.amount !== undefined && s.pay.mode === "typed" && edit.amount !== savedText(s.slot)) left[key] = { amount: edit.amount };
  }
  return left;
}

const emptied = (slot: WeekPlanSlot): WeekPlanSlot => ({ ...slot, employeeId: null, amount: 0 });

/** The edits that bring these rows back to how they look in `view` (undo), also when a row itself is gone by then. */
export function editsBack(view: PlanView, keys: string[]): PlanEdits {
  const back: PlanEdits = {};
  for (const s of view.slots) {
    if (!keys.includes(s.slot.key)) continue;
    const { slot, employeeId, start, end, pay, amount } = s;
    back[slot.key] = {
      employeeId,
      slot: emptied(slot),
      ...(slot.kind === "courier" ? {} : { start, end }),
      ...(pay.mode === "typed" ? { amount: pay.text } : {}),
      ...(pay.mode === "computed" && slot.kind === "stall" && employeeId ? { keep: { employeeId, start, end, amount } } : {}),
    };
  }
  return back;
}

/**
 * The edits on top of a plan that was read again. An edit stays only when its
 * row is still what the owner saw (`old`), or what a save of ours that failed
 * midway left there (`tried`). A row someone else changed shows their change,
 * and its label is in `lost`.
 */
export function rebaseEdits(old: WeekPlan, fresh: WeekPlan, edits: PlanEdits, tried?: WeekPlanSave | null): { edits: PlanEdits; lost: string[] } {
  if (old.weekStart !== fresh.weekStart) return { edits: {}, lost: [] };
  const out: PlanEdits = {};
  const lost: string[] = [];
  const view = viewPlan(old, edits, false);
  for (const [key, edit] of Object.entries(edits)) {
    const shown = view.slots.find((s) => s.slot.key === key);
    if (!shown) continue;
    const slot = fresh.slots.find((s) => s.key === key);
    const now = slot ? savedOf(slot) : { employeeId: null, start: null, end: null, amount: null };
    const ours = tried?.slots.find((r) => r.key === key);
    // An amount that moved matters only where one is being typed.
    const same = edit.amount !== undefined && shown.pay.mode === "typed" ? sameValue : samePlace;
    // An empty place that someone else filled, under a key of its own.
    const taken = !slot && !shown.slot.employeeId && shown.slot.kind !== "courier" && isFilled(fresh, shown.slot) && !isFilled(old, shown.slot);
    if (taken) lost.push(shown.slot.label);
    else if (same(now, savedOf(shown.slot)) || same(now, valueOf(shown)) || (ours && samePlace(now, ours))) {
      out[key] = slot || edit.slot ? edit : { ...edit, slot: emptied(shown.slot) };
    } else lost.push(shown.slot.label);
  }
  return { edits: out, lost };
}

// ---------- Talking to the server ----------

export type WeekSaveInput = { plan: WeekPlan; edits: PlanEdits; good: GoodRows; reprice: boolean; off?: string[]; afterFailure: boolean };
export type WeekSaveResult = {
  plan: WeekPlan;
  /** The edits that went out, and the keys of rows that were not taken. */
  sent: PlanEdits;
  refused: string[];
  /** For the owner: what was not saved and why. */
  notice: string | null;
};

export const lostText = (labels: string[]) => (labels.length ? `${labels.join(", ")}: השתנה בינתיים במקום אחר, אז השינוי כאן לא נשמר` : null);

/**
 * Sends a save. After a failure it first reads the week again, so the same old
 * request is never repeated. A row the server refused is in the answer, not an
 * error: the other rows were saved, and the fresh plan is shown.
 * `put` returns the answer's status and body, and throws when there is none.
 */
export function createWeekSender(io: {
  get: (week: string) => Promise<WeekPlan>;
  put: (save: WeekPlanSave) => Promise<{ status: number; body: unknown }>;
  failText: string;
}) {
  let tried: WeekPlanSave | null = null;
  return async ({ plan, edits, good, reprice, off, afterFailure }: WeekSaveInput): Promise<WeekSaveResult> => {
    let base = plan;
    let going = edits;
    let lost: string[] = [];
    if (afterFailure) {
      base = await io.get(plan.weekStart);
      const r = rebaseEdits(plan, base, edits, tried);
      going = r.edits;
      lost = r.lost;
    }
    const refused = Object.keys(edits).filter((k) => !(k in going));
    const save = base.closed ? null : toSave(base, going, good, reprice, off);
    if (!save) {
      tried = null;
      return { plan: base, sent: edits, refused, notice: lostText(lost) };
    }
    tried = save;
    const { status, body } = await io.put(save);
    if (status === 200 && body) {
      tried = null;
      return { plan: body as WeekPlan, sent: edits, refused, notice: lostText(lost) };
    }
    const answer = (body ?? {}) as Partial<WeekPlanConflict>;
    const error = answer.error || io.failText;
    if (status !== 409 || !answer.plan) throw new Error(error);
    tried = null;
    return {
      plan: answer.plan,
      sent: edits,
      // No list = the whole week can't be changed (it was closed).
      refused: [...refused, ...(answer.rejected ? answer.rejected.map((r) => r.key) : Object.keys(edits))],
      notice: [lostText(lost), error].filter(Boolean).join(". "),
    };
  };
}

/** The edits on the screen after a save came back. `before` is the plan they were made on. */
export function afterSave(before: WeekPlan, r: WeekSaveResult, edits: PlanEdits): PlanEdits {
  const old = viewPlan(before, edits, false);
  const kept: PlanEdits = {};
  for (const [key, edit] of Object.entries(edits)) {
    if (r.refused.includes(key)) continue;
    // Someone chosen since then, on a row that is gone by now, keeps the row.
    const slot = old.slots.find((s) => s.slot.key === key)?.slot;
    kept[key] = edit !== r.sent[key] && !edit.slot && slot && !r.plan.slots.some((s) => s.key === key) ? { ...edit, slot: emptied(slot) } : edit;
  }
  return editsLeft(r.plan, kept, r.sent);
}

/**
 * The plan is of another week than the one on the screen (the week turned over
 * while the page was open). The edits, the remembered rows, the undo and the
 * waiting save all belong to the old week and must be dropped.
 */
export const isOtherWeek = (old: WeekPlan | null, fresh: WeekPlan) => old !== null && old.weekStart !== fresh.weekStart;

export type CostSlice = { key: string; name: string; amount: number };

/** The ring: what each person costs. Never more than 5 lines: the biggest 4 and the rest as "אחרים", or 5 people. */
export function costSlices(plan: WeekPlan, view: PlanView, top = 4): CostSlice[] {
  const by = new Map<string, CostSlice>();
  const add = (key: string, name: string, amount: number) => {
    const now = by.get(key);
    by.set(key, { key, name: now?.name ?? name, amount: round2((now?.amount ?? 0) + amount) });
  };
  for (const s of view.slots) if (s.employeeId && !plan.skipped?.includes(s.employeeId)) add(s.employeeId, s.person?.name ?? "עובד", s.amount);
  for (const f of plan.fixed) add(f.id, f.name, f.amount);
  const rows = [...by.values()].filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount);
  // Money of nobody on Friday: people without a slot, and budget nobody got yet. The lines sum to weekPlanTotal.
  const loose = plan.elsewhere + (plan.unsplit ?? 0);
  const fits = loose > 0 ? top : top + 1;
  const own = rows.length <= fits ? rows : rows.slice(0, top);
  const rest = rows.slice(own.length);
  const others = round2(rest.reduce((a, r) => a + r.amount, 0) + Math.max(0, loose));
  if (others <= 0) return own;
  return [...own, { key: "others", name: rest.length > 0 ? `אחרים (${rest.length})` : plan.elsewhere > 0 ? "לא משובצים" : "תקציב שלא חולק", amount: others }];
}

/** First names, for buttons and the ring's list; whoever shares one keeps the full name. */
export function shortNames(people: { id: string; name: string }[]): Map<string, string> {
  const first = (name: string) => name.trim().split(/\s+/)[0];
  const count = new Map<string, number>();
  for (const p of people) count.set(first(p.name), (count.get(first(p.name)) ?? 0) + 1);
  return new Map(people.map((p) => [p.id, count.get(first(p.name)) === 1 ? first(p.name) : p.name]));
}
