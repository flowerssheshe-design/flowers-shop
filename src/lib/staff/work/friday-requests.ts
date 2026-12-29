// "אני יכול לעבוד בשישי": a worker asks for a Friday and the jobs they can do,
// and the owner sees who asked. Whether someone was taken is never saved: it is
// read from the schedule itself (shifts, and the courier of the week), so the
// answer can't disagree with the plan. Pure, for the server and the screens.

import type { WorkType } from "@/lib/staff/access";
import { SHIFT_TYPE_LABELS } from "@/lib/staff/ops/labels";
import type { WeekPlanKind } from "@/lib/staff/owner/week-plan-types";
import { addDays } from "@/lib/staff/week";
import type { Offer, OfferRate } from "./friday-offers";

export const JOB_ORDER: WorkType[] = ["stall_seller", "courier", "supply_runner", "folder"];

/** The place in the week plan that each job fills. */
export const JOB_KIND: Record<WorkType, WeekPlanKind> = {
  stall_seller: "stall",
  courier: "courier",
  supply_runner: "supply",
  folder: "fold",
};

/** Where a person works on a Friday. No hours for the courier of the week. */
export type Placement = {
  kind: WeekPlanKind;
  label: string;
  start: string | null;
  end: string | null;
  /** Only in the worker's own answer: their pay for it (friday-offers.ts). */
  rate?: OfferRate | null;
  amount?: number | null;
};

/** none = didn't ask, waiting = asked, scheduled = in the plan, declined = not this time. */
export type FridayState = "none" | "waiting" | "scheduled" | "declined";

/** The saved row. "accepted" is never written by us; if it is there, it still only means "asked". */
export type RequestStatus = "open" | "accepted" | "declined" | "cancelled";
export type RequestRow = { employee_id: string; work_date: string; work_types: string[] | null; status: RequestStatus; created_at: string; job_times?: JobTimes | null };
/** When each job was asked for (migration 067). A job without a time: when the request was made. */
export type JobTimes = Partial<Record<WorkType, string>>;

/** The times to save with a changed request: a job that stays keeps its place in the line, a new one starts at its end. */
export function jobTimesFor(jobs: readonly WorkType[], before: RequestRow | null | undefined, now: string): JobTimes {
  const had = asked(before) ? allowedJobs(before!.work_types, JOB_ORDER) : [];
  return Object.fromEntries(jobs.map((j) => [j, had.includes(j) ? (before!.job_times?.[j] ?? before!.created_at) : now]));
}

export type MyFriday = {
  date: string;
  state: FridayState;
  jobs: WorkType[];
  placements: Placement[];
  /** Hours and pay of every job they can ask for. Left out when they could not be read. */
  offers?: Offer[];
};
export type MyFridaysResponse = {
  /** False before migration 064. */
  ready: boolean;
  /** The jobs they registered for; empty for owners. */
  jobs: WorkType[];
  fridays: MyFriday[];
};

/** The coming Friday (today, when it is Friday) and the one after. */
export function comingFridays(today: string): [string, string] {
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  const first = addDays(today, (5 - day + 7) % 7);
  return [first, addDays(first, 7)];
}

export function isFriday(date: string): boolean {
  const d = new Date(`${date}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date && d.getUTCDay() === 5;
}

/** The Sunday its week starts on. */
export const weekOfFriday = (friday: string) => addDays(friday, -5);

/** Of `list`, the jobs they are registered for, each once. */
export function allowedJobs(list: readonly unknown[] | null | undefined, registered: readonly string[]): WorkType[] {
  return JOB_ORDER.filter((j) => registered.includes(j) && (list ?? []).includes(j));
}

const asked = (r: Pick<RequestRow, "status"> | null | undefined) => r?.status === "open" || r?.status === "accepted";

export function fridayState(request: Pick<RequestRow, "status"> | null | undefined, placements: readonly Placement[] | undefined): FridayState {
  if (placements && placements.length > 0) return "scheduled";
  if (!request) return "none";
  return request.status === "declined" ? "declined" : asked(request) ? "waiting" : "none";
}

/** Who works that Friday, by employee, from the saved shifts and the courier of the week. */
export function placementsFrom(
  shifts: { employee_id: string; work_date: string; start_time: string; end_time: string; shift_type: string; stall_name?: string | null }[],
  courierId: string | null,
  friday: string,
): Map<string, Placement[]> {
  const out = new Map<string, Placement[]>();
  const add = (id: string, p: Placement) => out.set(id, [...(out.get(id) ?? []), p]);
  const kinds: Record<string, WeekPlanKind> = { stall: "stall", supply: "supply", fold: "fold", courier: "courier" };
  for (const s of [...shifts].sort((a, b) => a.start_time.localeCompare(b.start_time))) {
    const kind = kinds[s.shift_type];
    if (s.work_date !== friday || !kind) continue;
    add(s.employee_id, { kind, label: s.stall_name || SHIFT_TYPE_LABELS[s.shift_type], start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5) });
  }
  if (courierId && !out.get(courierId)?.some((p) => p.kind === "courier")) {
    add(courierId, { kind: "courier", label: SHIFT_TYPE_LABELS.courier, start: null, end: null });
  }
  return out;
}

/** The same from the week plan on the owner's screen, with changes that are still being saved. */
export function placementsFromPlan(
  slots: readonly { kind: WeekPlanKind; label: string; employeeId: string | null; start: string | null; end: string | null }[],
): Map<string, Placement[]> {
  const out = new Map<string, Placement[]>();
  for (const { employeeId, kind, label, start, end } of slots) {
    if (employeeId) out.set(employeeId, [...(out.get(employeeId) ?? []), { kind, label, start: start || null, end: end || null }]);
  }
  return out;
}

export const TAKEN = "כבר שובצת לשישי הזה. כדי לשנות מדברים עם הבעלים.";
export const NOT_THIS_TIME = "הפעם לא צריך. אפשר לבקש שישי אחר.";

/** A worker's change to one Friday: what to save, or why not. No jobs = they take the request back. */
export function checkMyRequest(input: {
  today: string;
  friday: string;
  jobs: readonly string[];
  registered: readonly string[];
  state: FridayState;
}): { ok: true; jobs: WorkType[] } | { ok: false; status: 400 | 403 | 409; error: string } {
  if (!comingFridays(input.today).includes(input.friday)) {
    return { ok: false, status: 400, error: "אפשר לבקש רק את שני ימי שישי הקרובים. רעננו את הדף." };
  }
  const jobs = allowedJobs(input.jobs, input.registered);
  if (jobs.length !== new Set(input.jobs).size) {
    return { ok: false, status: 403, error: "אחת העבודות לא רשומה אצלך. רעננו את הדף." };
  }
  if (input.state === "scheduled") return { ok: false, status: 409, error: TAKEN };
  if (input.state === "declined") return { ok: false, status: 409, error: NOT_THIS_TIME };
  return { ok: true, jobs };
}

// ---------- The owner's side ----------

export type Asker = {
  id: string;
  name: string;
  phone: string;
  jobs: WorkType[];
  declined: boolean;
  /** When they asked for each job. */
  times?: JobTimes;
  /** From the saved schedule. */
  placements: Placement[];
};
export type WorkRequestsResponse = { ready: boolean; friday: string; people: Asker[] };

/** Who asked for a Friday, first come first. Only active workers, and only jobs they are still registered for. */
export function askersOf(
  rows: RequestRow[],
  employees: { id: string; full_name: string; phone: string | null; work_types: string[] | null; is_active: boolean }[],
  placements: Map<string, Placement[]>,
): Asker[] {
  const byId = new Map(employees.map((e) => [e.id, e]));
  return [...rows]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .flatMap((r) => {
      const e = byId.get(r.employee_id);
      const jobs = allowedJobs(r.work_types, e?.work_types ?? []);
      if (!e || !e.is_active || jobs.length === 0 || (!asked(r) && r.status !== "declined")) return [];
      return [{ id: e.id, name: e.full_name, phone: e.phone ?? "", jobs, declined: r.status === "declined", times: Object.fromEntries(jobs.map((j) => [j, r.job_times?.[j] ?? r.created_at])), placements: placements.get(e.id) ?? [] }];
    });
}

/**
 * For a person picker of the week plan: whoever asked for this work comes
 * first, by when they asked; everyone else stays in the order they were in.
 */
export function askedFirst<P extends { id: string }>(people: readonly P[], kind: WeekPlanKind, askers: readonly Asker[]): { asked: P[]; others: P[] } {
  const job = JOB_ORDER.find((j) => JOB_KIND[j] === kind)!;
  const want = byTime(askers.filter((a) => !a.declined && a.jobs.includes(job)), job).map((a) => a.id);
  const byId = new Map(people.map((p) => [p.id, p]));
  return {
    asked: want.flatMap((id) => byId.get(id) ?? []),
    others: people.filter((p) => !want.includes(p.id)),
  };
}

export type JobAskers = { job: WorkType; people: Asker[] };

/** First come, first: by when they asked for this job. */
function byTime(list: readonly Asker[], job: WorkType): Asker[] {
  const at = (a: Asker) => Date.parse(a.times?.[job] ?? "") || 0;
  return [...list].sort((a, b) => at(a) - at(b));
}

/** The list by job. Within a job: by when they asked; whoever was told no is last. */
export function askersByJob(askers: readonly Asker[]): JobAskers[] {
  return JOB_ORDER.map((job) => ({ job, people: byTime(askers.filter((a) => a.jobs.includes(job)), job).sort((a, b) => Number(a.declined && !a.placements.length) - Number(b.declined && !b.placements.length)) })).filter(
    (g) => g.people.length > 0,
  );
}

/** The empty places of the plan that this person asked for. */
export function placesFor<S extends { kind: WeekPlanKind; employeeId: string | null }>(asker: Asker, slots: readonly S[]): S[] {
  const kinds = asker.jobs.map((j) => JOB_KIND[j]);
  return slots.filter((s) => !s.employeeId && kinds.includes(s.kind));
}
