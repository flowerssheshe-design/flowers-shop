// Pay per order through a worker's own link (owner, 2026-12-28: for every
// worker, not only the order manager). The two rules that keep it fair and
// keep the past as it was. No imports from the pay files, so they can use it.

import { normalizePhone } from "@/lib/staff/phone";
import { addDays } from "@/lib/staff/week";

/**
 * The first week (Sunday) of the new rules. Weeks before it are counted and
 * paid exactly as before, also when an old week is opened and closed again.
 * If the pay change goes live after this week was closed, move it to the
 * Sunday of the week it goes live in.
 */
export const LINK_PAY_START_WEEK = "2026-12-27";

/** An order the worker made for their own phone. */
export function isOwnOrder(workerPhone: string | null | undefined, customerPhone: string | null | undefined): boolean {
  const mine = normalizePhone(workerPhone);
  return mine !== null && mine === normalizePhone(customerPhone);
}

/**
 * Whether an order through a link has earned its pay (owner, 2026-12-28): the
 * customer got it, or its Friday is over and it was approved and never
 * cancelled, so a seller who forgot "נאסף" costs the worker nothing. The
 * Friday is over the day after, or when its week closed (Friday at 17:00):
 * closing archives the orders, and what they were is kept (migration 065).
 * The closing itself, which freezes the pay, counts with `today` = Saturday.
 */
export function isEarned(o: { status: string; status_before_archive?: string | null }, week: string, today: string): boolean {
  const status = o.status === "archived" ? o.status_before_archive : o.status;
  if (status === "completed") return true;
  const friday = addDays(week, 5);
  const over = o.status === "archived" ? friday <= today : friday < today;
  return status === "approved" && week >= LINK_PAY_START_WEEK && over;
}

/** Whether a completed order through a worker's link counts for them in that week. */
export function countsForPay(week: string, workerPhone: string | null | undefined, customerPhone: string | null | undefined): boolean {
  return week < LINK_PAY_START_WEEK || !isOwnOrder(workerPhone, customerPhone);
}
