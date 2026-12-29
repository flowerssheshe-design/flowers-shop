// Which Friday an order is for (docs/stock-plan.md, §4 and §5.1).
//
// Website customers can order for this Friday or up to 3 Fridays ahead, and a
// bouquet that is sold out for this week goes into the cart for next Friday.
// Such orders carry orders.for_friday (migration 058). An order without it
// belongs to the business week its created_at falls in, as before.
//
// Before migration 058 runs the column does not exist: every helper here falls
// back to the created_at window, so nothing breaks.

import { addDays } from "@/lib/staff/week";

type Admin = { from: (table: string) => unknown };
type Range = { from: Date | string; to: Date | string };

/**
 * How many Fridays after this one an order can be for. 0 = only this Friday
 * (owner, 2026-12-28, for now). To bring later Fridays back, set 3; before
 * that, week-close.ts must stop archiving orders of a Friday still to come,
 * and OrderEdit.tsx needs a way to move an order to another Friday.
 */
export const FRIDAYS_AHEAD: number = 0;

/** Said when an order is asked for a later Friday. */
export const ONLY_THIS_FRIDAY = "כרגע אפשר להזמין רק לשישי הקרוב.";

/** The Friday of a business week (weeks start on Sunday). */
export function fridayOfWeek(weekStart: string): string {
  return addDays(weekStart, 5);
}

const iso = (d: Date | string) => (typeof d === "string" ? d : d.toISOString());

/**
 * PostgREST "or" filter: orders for this week's Friday, plus orders without a
 * Friday that were made inside the week's window.
 */
export function weekOrdersOr(range: Range, friday: string): string {
  return `and(for_friday.is.null,created_at.gte."${iso(range.from)}",created_at.lt."${iso(range.to)}"),for_friday.eq.${friday}`;
}

let probe: { ok: boolean; at: number } | null = null;

/** Does orders.for_friday exist yet (migration 058)? Cached; re-checked every minute until it does. */
export async function ordersHaveFriday(admin: Admin): Promise<boolean> {
  if (probe && (probe.ok || Date.now() - probe.at < 60_000)) return probe.ok;
  let ok = false;
  try {
    const q = admin.from("orders") as { select?: (c: string) => { limit?: (n: number) => PromiseLike<{ error?: unknown; data?: unknown }> } };
    const res = await q.select?.("for_friday").limit?.(1);
    ok = !!res && !res.error && Array.isArray(res.data);
  } catch {
    ok = false;
  }
  probe = { ok, at: Date.now() };
  return ok;
}

/** For tests. */
export function resetOrderFridayProbe() {
  probe = null;
}

type Filterable = {
  or?: (f: string) => unknown;
  gte: (c: string, v: string) => unknown;
};

/**
 * Narrows an orders query to one business week: by Friday when the column
 * exists, otherwise by the created_at window.
 */
export async function inOrderWeek<Q>(admin: Admin, query: Q, range: Range, weekStart: string): Promise<Q> {
  const q = query as unknown as Filterable;
  if (typeof q.or === "function" && (await ordersHaveFriday(admin))) {
    return q.or(weekOrdersOr(range, fridayOfWeek(weekStart))) as Q;
  }
  return (q.gte("created_at", iso(range.from)) as { lt: (c: string, v: string) => Q }).lt("created_at", iso(range.to));
}

/** Leaves out orders for a later Friday (still open orders from earlier weeks stay). */
export async function notAfterWeek<Q>(admin: Admin, query: Q, weekStart: string): Promise<Q> {
  const q = query as unknown as Filterable;
  if (typeof q.or === "function" && (await ordersHaveFriday(admin))) {
    return q.or(`for_friday.is.null,for_friday.lte.${fridayOfWeek(weekStart)}`) as Q;
  }
  return query;
}

/** The Fridays a customer can pick: this one (when still open) and up to 3 more. */
export function orderableFridays(weekStart: string, thisFridayOpen: boolean, ahead = FRIDAYS_AHEAD): string[] {
  const first = fridayOfWeek(weekStart);
  const out: string[] = thisFridayOpen ? [first] : [];
  for (let i = 1; i <= ahead; i++) out.push(addDays(first, 7 * i));
  return out;
}
