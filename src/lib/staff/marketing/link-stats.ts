// "הקישור שלי": how many orders came through a worker's link and what they
// earned. The same week and the same rate the pay page uses. Pure; only
// numbers come out of here, never who ordered.

import { countHandled, sundayOf, type PayContext } from "@/lib/staff/pay-context";
import { employeeForWeek, isOwnerEmployee, orderPayRate, type PayEmployee } from "@/lib/staff/payroll";
import { israelDate } from "@/lib/staff/week";
import { isEarned, isOwnOrder } from "./link-pay";

export type LinkOrder = {
  tracking_link_id: string | null;
  created_at: string;
  for_friday?: string | null;
  status: string;
  status_before_archive?: string | null;
  customer_phone?: string | null;
};

export type LinkTotals = { orders: number; earned: number };

export type MyLinkResponse = {
  isOwner: boolean;
  /** null = no link (an owner, before migration 060, or the owner switched it off). */
  link: { slug: string } | null;
  off: boolean;
  /** For each order this week; 0 = not paid for it. */
  rate: number;
  week: LinkTotals;
  all: LinkTotals;
  /** Ordered, and the pay is not earned yet. */
  waiting: number;
  /** Of those, the ones for this week: paid too, if they reach the customer. */
  coming: number;
};

/** The week an order counts in: of the Friday it is for, else of the day it was made (as countHandled). */
export function orderWeek(o: Pick<LinkOrder, "created_at" | "for_friday">): string {
  return sundayOf(o.for_friday ? String(o.for_friday) : israelDate(new Date(o.created_at)));
}

const WAITING = ["pending", "pending_payment", "approved", "confirmed"];
const round2 = (n: number) => Math.round(n * 100) / 100;

/** `orders`: every website order through this worker's own links, in any status. */
export function linkStats(input: {
  employee: PayEmployee & { phone?: string | null };
  linkIds: readonly string[];
  orders: readonly LinkOrder[];
  ctx: PayContext | undefined;
  weekStart: string;
  /** Today in Israel. */
  today?: string;
}): Pick<MyLinkResponse, "rate" | "week" | "all" | "waiting" | "coming"> {
  const { employee, orders, ctx, weekStart } = input;
  const owners = new Map(input.linkIds.map((id) => [id, employee.id]));
  const today = input.today ?? israelDate();
  const rateIn = (week: string) => (isOwnerEmployee(employee) ? 0 : orderPayRate(employeeForWeek(employee, ctx, week)));

  const week: LinkTotals = { orders: 0, earned: 0 };
  const all: LinkTotals = { orders: 0, earned: 0 };
  countHandled([...orders], owners, new Map([[employee.id, employee.phone ?? null]]), today).forEach((byEmployee, w) => {
    const n = byEmployee.get(employee.id) ?? 0;
    const earned = n * rateIn(w);
    all.orders += n;
    all.earned = round2(all.earned + earned);
    if (w === weekStart) {
      week.orders += n;
      week.earned = round2(week.earned + earned);
    }
  });
  const waitingOrders = orders.filter(
    (o) => WAITING.includes((o.status === "archived" ? o.status_before_archive : o.status) ?? "") && !isEarned(o, orderWeek(o), today) && owners.has(o.tracking_link_id ?? "") && !isOwnOrder(employee.phone, o.customer_phone),
  );
  const coming = waitingOrders.filter((o) => orderWeek(o) === weekStart && !(o.status === "archived" && o.status_before_archive !== "approved")).length;
  return { rate: rateIn(weekStart), week, all, waiting: waitingOrders.length, coming };
}

/** The message a worker sends with their link. Doesn't say "I work here" in one gender. */
export function linkShareText(url: string): string {
  return `היי! רוצים פרחים יפים לשישי? מזמינים בקלות ב"לתת מהלב - פרחים בכל שישי", דרך הקישור שלי:\n${url}`;
}

export const linkUrl = (siteUrl: string, slug: string) => `${siteUrl.replace(/\/+$/, "")}/go/${slug}`;
