// What a Friday's work is worth, for the worker who asks for it: which job,
// from when to when, the pay and what it comes to. The hours are only typical
// (the plan is made later), and the pay is always the person's own. Pure.

import type { WorkType } from "@/lib/staff/access";
import { DEFAULT_HOURS, hoursBetween } from "@/lib/staff/owner/week-plan-view";
import type { WeekPlanKind } from "@/lib/staff/owner/week-plan-types";
import { JOB_KIND, type Placement } from "./friday-requests";

export type OfferRate = { type: "hourly" | "per_shift"; rate: number };
/** start/end: null for the courier. rate/amount: null = the owner has not set a pay. */
export type Offer = { job: WorkType; start: string | null; end: string | null; rate: OfferRate | null; amount: number | null };
/** Their own pay by kind of work. */
export type MyRates = Record<WeekPlanKind, OfferRate | null>;

type Shift = { work_date: string; shift_type: string; start_time: string; end_time: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

function worth(rate: OfferRate | null, start: string | null, end: string | null): number | null {
  if (!rate) return null;
  if (rate.type === "per_shift") return round2(rate.rate);
  const hours = start && end ? hoursBetween(start, end) : null;
  return hours === null ? null : round2(hours * rate.rate);
}

/** The usual hours of a job: those most people have that Friday, else on the last Friday that had it, else the plan's own start. */
export function usualHours(shifts: readonly Shift[], kind: Exclude<WeekPlanKind, "courier">, friday: string): { start: string; end: string } {
  const all = shifts.filter((s) => s.shift_type === kind && s.work_date <= friday && hoursBetween(s.start_time, s.end_time) !== null);
  const day = all.map((s) => s.work_date).sort().at(-1);
  const count = new Map<string, number>();
  for (const s of all) if (s.work_date === day) count.set(`${s.start_time.slice(0, 5)}-${s.end_time.slice(0, 5)}`, (count.get(`${s.start_time.slice(0, 5)}-${s.end_time.slice(0, 5)}`) ?? 0) + 1);
  const best = Array.from(count).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0].split("-");
  return best ? { start: best[0], end: best[1] } : DEFAULT_HOURS[kind];
}

export function offersFor(jobs: readonly WorkType[], rates: MyRates, shifts: readonly Shift[], friday: string): Offer[] {
  return jobs.map((job) => {
    const kind = JOB_KIND[job];
    const { start, end } = kind === "courier" ? { start: null, end: null } : usualHours(shifts, kind, friday);
    return { job, start, end, rate: rates[kind], amount: worth(rates[kind], start, end) };
  });
}

/**
 * The pay of the places they already have. A seller and the courier are paid
 * what was saved for them (`saved`): when it is not what their pay gives, the
 * saved money is shown and never the rate.
 */
export function withPay(placements: readonly Placement[], rates: MyRates, saved: number): Placement[] {
  const budget = (p: Placement) => p.kind === "stall" || p.kind === "courier";
  const all = placements.map((p) => ({ ...p, rate: rates[p.kind], amount: worth(rates[p.kind], p.start, p.end) }));
  const mine = all.filter(budget);
  if (saved > 0 && Math.abs(mine.reduce((a, p) => a + (p.amount ?? 0), 0) - saved) < 0.011) return all;
  return all.map((p) => {
    if (!budget(p)) return p;
    if (saved > 0) return { ...p, rate: null, amount: mine.length === 1 ? saved : null };
    return { ...p, amount: null };
  });
}
