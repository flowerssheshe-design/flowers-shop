// The owner's "השבוע" (owner, 2026-12-30): which part of the week it is, who is
// still missing on Friday, and the place to offer someone who asked to work. Pure.

import { addDays } from "@/lib/staff/week";
import { placesFor, type Asker } from "@/lib/staff/work/friday-requests";
import { lineTotal } from "./unit-cost";
import type { WeekPlan } from "./week-plan-types";
import { viewPlan, type SlotView } from "./week-plan-view";

/** Before Friday: getting ready. Friday: live. After it: the summary. */
export type WeekPhase = "before" | "friday" | "after";
export function weekPhase(weekStart: string, today: string): WeekPhase {
  const friday = addDays(weekStart, 5);
  return today < friday ? "before" : today === friday ? "friday" : "after";
}

export const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** From this many days before Friday an empty place is something to handle; earlier it is only a number. */
export const STAFF_SOON_DAYS = 2;
/** The supplier order is something to handle in its last hours. */
export const SUPPLIER_SOON_HOURS = 36;

/**
 * The places Friday can't do without: every stall, the pickup and the courier.
 * With no folder chosen the driver folds, and a second seller is extra.
 */
export function staffing(plan: WeekPlan): { places: number; filled: number; missing: SlotView[] } {
  const slots = viewPlan(plan, {}, false).slots;
  const missing: SlotView[] = [];
  const seen = new Set<string>();
  let places = 0;
  for (const s of slots) {
    if (s.slot.kind === "fold") continue;
    const at = `${s.slot.kind}:${s.slot.stallId ?? ""}`;
    if (seen.has(at)) continue;
    seen.add(at);
    places += 1;
    if (!slots.some((x) => x.employeeId && x.slot.kind === s.slot.kind && x.slot.stallId === s.slot.stallId)) missing.push(s);
  }
  return { places, filled: places - missing.length, missing };
}

export type Offered = { asker: Asker; /** The missing place to fill with one tap. */ best: SlotView | null; /** Every other empty place they asked for. */ others: SlotView[] };

/** Who asked to work and still waits for an answer, first come first, each with the places left for them. */
export function offered(plan: WeekPlan, askers: readonly Asker[]): Offered[] {
  const slots = viewPlan(plan, {}, false).slots;
  const placed = new Set(slots.flatMap((s) => (s.employeeId ? [s.employeeId] : [])));
  const missing = new Set(staffing(plan).missing.map((s) => s.slot.key));
  const known = new Set(plan.people.map((p) => p.id));
  return askers
    .filter((a) => !a.declined && !placed.has(a.id))
    .map((asker) => {
      const free = known.has(asker.id)
        ? placesFor(
            asker,
            slots.map((s) => ({ kind: s.slot.kind, employeeId: s.employeeId, view: s })),
          ).map((x) => x.view)
        : [];
      const best = free.find((s) => missing.has(s.slot.key)) ?? null;
      return { asker, best, others: free.filter((s) => s !== best) };
    });
}

// ---------- What is out of the ordinary ----------

/** One unusual thing: said in one line, and with several of a kind each has its own line inside. */
export type Odd = { key: string; title: string; lines?: { name: string; amount: string }[] };

const shekels = (n: number) => `₪${(Math.round(n * 100) / 100).toLocaleString("he-IL")}`;

/** What the supplier brought against what was ordered, and what was paid against what it costs. */
export function supplierOdd(w: { paid: number | null; lines: { product_id: string; title: string; ordered: number; received: number | null; unit_cost: number | null }[] } | null): Odd[] {
  if (!w) return [];
  const out: Odd[] = [];
  const group = (key: string, list: typeof w.lines, many: (n: number) => string) => {
    if (list.length === 0) return;
    const text = (l: (typeof list)[number]) => `${l.received} מתוך ${l.ordered}`;
    out.push(
      list.length === 1
        ? { key, title: `${list[0].title}: ${list[0].ordered === 0 ? `הגיעו ${list[0].received} שלא הוזמנו` : `הגיעו ${list[0].received} במקום ${list[0].ordered}`}` }
        : { key, title: many(list.length), lines: list.map((l) => ({ name: l.title, amount: text(l) })) },
    );
  };
  group(
    "less",
    w.lines.filter((l) => l.received !== null && l.received < l.ordered),
    (n) => `הגיע פחות מ-${n} סוגי זרים`,
  );
  group(
    "more",
    w.lines.filter((l) => l.received !== null && l.received > l.ordered),
    (n) => `הגיע יותר מ-${n} סוגי זרים`,
  );
  // Only when every price is known: without one the sum means nothing.
  const came = w.lines.filter((l) => (l.received ?? l.ordered) > 0);
  if (w.paid !== null && came.length > 0 && came.every((l) => (l.unit_cost ?? 0) > 0)) {
    const cost = came.reduce((n, l) => n + lineTotal(l.unit_cost!, l.received ?? l.ordered), 0);
    const over = Math.round((w.paid - cost) * 100) / 100;
    if (Math.abs(over) >= 1)
      out.push({
        key: "paid",
        title: `שולם לספק ${shekels(Math.abs(over))} ${over > 0 ? "יותר" : "פחות"} ממה שצריך`,
        lines: [
          { name: "שולם", amount: shekels(w.paid) },
          { name: "מחיר הזרים", amount: shekels(cost) },
        ],
      });
  }
  return out;
}

/** Minutes after its hour that a stall that did not open is unusual. */
const LATE_OPEN_MIN = 20;

/** Stalls still closed after their hour, and tills that don't match the sales. `now` = "HH:MM" in Israel. */
export function stallsOdd(
  stalls: {
    id: string;
    name: string;
    opened: boolean;
    start: string | null;
    cashGap: number | null;
    /** Bouquets missing at closing (more left = negative). */ leftGap?: number | null;
    /** Bouquets that ran out while open. */ out?: string[];
  }[],
  now: string,
): Odd[] {
  const out: Odd[] = [];
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const late = stalls.filter((s) => !s.opened && s.start && minutes(now) >= minutes(s.start) + LATE_OPEN_MIN);
  if (late.length > 0)
    out.push(
      late.length === 1
        ? { key: "late", title: `${late[0].name} עוד לא נפתח` }
        : { key: "late", title: `${late.length} דוכנים עוד לא נפתחו`, lines: late.map((s) => ({ name: s.name, amount: `היה אמור ב-${s.start}` })) },
    );
  const gaps = stalls.filter((s) => s.cashGap !== null && Math.abs(s.cashGap) >= 1);
  const say = (n: number) => (n < 0 ? `חסרים ${shekels(-n)}` : `עודף ${shekels(n)}`);
  if (gaps.length > 0)
    out.push(
      gaps.length === 1
        ? { key: "cash", title: `${gaps[0].name}: ${say(gaps[0].cashGap!)} בקופה` }
        : { key: "cash", title: `הקופה לא מתאימה ב-${gaps.length} דוכנים`, lines: gaps.map((s) => ({ name: s.name, amount: say(s.cashGap!) })) },
    );
  const bouquets = stalls.filter((s) => s.leftGap);
  const count = (n: number) => (n > 0 ? `חסרים ${n} זרים` : `${-n} זרים יותר`);
  if (bouquets.length > 0)
    out.push(
      bouquets.length === 1
        ? { key: "left", title: `${bouquets[0].name}: ${count(bouquets[0].leftGap!)} בסגירה` }
        : { key: "left", title: `ספירת הזרים לא מתאימה ב-${bouquets.length} דוכנים`, lines: bouquets.map((s) => ({ name: s.name, amount: count(s.leftGap!) })) },
    );
  const empty = stalls.filter((s) => (s.out?.length ?? 0) > 0);
  if (empty.length > 0)
    out.push(
      empty.length === 1 && empty[0].out!.length === 1
        ? { key: "out", title: `${empty[0].name}: נגמר ${empty[0].out![0]}` }
        : {
            key: "out",
            title: empty.length === 1 ? `${empty[0].name}: נגמרו ${empty[0].out!.length} סוגי זרים` : `נגמרו זרים ב-${empty.length} דוכנים`,
            lines: empty.map((s) => ({ name: s.name, amount: s.out!.join(", ") })),
          },
    );
  return out;
}
