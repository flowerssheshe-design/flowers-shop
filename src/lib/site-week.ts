// The website by part of the week (docs/stock-plan.md, §5.1 and §6). Pure:
// shared by the API, the storefront and the tests.
//
//   preorder  Sunday until "נשלח לספק": order for Friday, no limit, no numbers.
//   live      after "נשלח" until Thursday: only what was ordered from the
//             supplier; a number only when few are left.
//   friday    Friday at the stalls: "זמין עכשיו" by what is left at the stalls.
//   closed    all stalls closed (Friday afternoon / Saturday): next Friday only.
//
// While later Fridays can be ordered (FRIDAYS_AHEAD), a sold-out bouquet is
// never blocked: the cart button puts it in for next Friday, and later Fridays
// have no stock limit. Without them it is sold out, with only the waitlist.

import { addDays } from "@/lib/staff/week";
import { FRIDAYS_AHEAD, fridayOfWeek } from "@/lib/staff/order-week";

export type SitePhase = "preorder" | "live" | "friday" | "closed";

/** "נשארו 3" shows from this many down (docs/stock-plan.md §9, row 5). */
export const LOW_STOCK = 5;

export function sitePhase(input: {
  /** The store mode: preorder until the supplier order was sent. */
  mode: "preorder" | "realtime";
  /** 0 = Sunday … 6 = Saturday (Israel). */
  weekday: number;
  /** Every stall stopped taking orders for today. */
  stallsDone: boolean;
}): SitePhase {
  if (input.mode === "preorder") return "preorder";
  if (input.stallsDone || input.weekday === 6) return "closed";
  if (input.weekday === 5) return "friday";
  return "live";
}

export type SiteWeek = {
  phase: SitePhase;
  /** This business week's Friday, "YYYY-MM-DD". */
  thisFriday: string;
  /** The Fridays a customer can order for, the default first. */
  fridays: string[];
};

export function siteWeek(weekStart: string, phase: SitePhase, ahead = FRIDAYS_AHEAD): SiteWeek {
  const thisFriday = fridayOfWeek(weekStart);
  const fridays = phase === "closed" ? [] : [thisFriday];
  for (let i = 1; i <= ahead; i++) fridays.push(addDays(thisFriday, 7 * i));
  return { phase, thisFriday, fridays };
}

/** Can an order be for a Friday after this one? (FRIDAYS_AHEAD) */
export function laterFridays(week: SiteWeek): boolean {
  return week.fridays.some((f) => f > week.thisFriday);
}

/** Is stock counted for an order for this Friday? Only this week's, once live. */
export function stockLimited(week: SiteWeek, friday: string): boolean {
  return friday === week.thisFriday && (week.phase === "live" || week.phase === "friday");
}

/** The Friday after this one (where a sold-out bouquet goes). */
export function nextFriday(week: SiteWeek): string {
  return addDays(week.thisFriday, 7);
}

export type CardState = {
  /** Sold out for the Friday the cart is for: the soft "אזל" tag. */
  soldOut: boolean;
  /** "נשארו 3", or null. */
  left: number | null;
  /** The small line under the price. */
  note: string;
  /** The cart button. */
  button: string;
  /** Pressing the button moves the cart to next Friday. */
  movesToNextFriday: boolean;
  /** The most that can go in the cart for this Friday (null = no limit). */
  max: number | null;
};

/** "19.12" */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
}

export function cardState(week: SiteWeek, cartFriday: string, stock: number): CardState {
  const later = cartFriday !== week.thisFriday;
  if (week.phase === "closed") {
    return { soldOut: false, left: null, note: "הדוכנים נסגרו להיום", button: "הוספה לסל · לשישי הבא", movesToNextFriday: false, max: null };
  }
  if (later || week.phase === "preorder") {
    const when = later ? `לשישי ${shortDate(cartFriday)}` : "להזמנה לשישי";
    return { soldOut: false, left: null, note: when, button: "הוספה לסל", movesToNextFriday: false, max: null };
  }
  const friday = week.phase === "friday";
  if (stock <= 0 && !laterFridays(week)) {
    const note = friday ? "אזל להיום" : "אזל לשבוע הזה";
    return { soldOut: true, left: null, note, button: note, movesToNextFriday: false, max: 0 };
  }
  if (stock <= 0) {
    return {
      soldOut: true,
      left: null,
      note: friday ? "אזל להיום" : "אזל לשבוע הזה",
      button: "הוספה לסל · לשישי הבא",
      movesToNextFriday: true,
      max: 0,
    };
  }
  return {
    soldOut: false,
    left: stock <= LOW_STOCK ? stock : null,
    note: friday ? "זמין עכשיו" : "זמין",
    button: "הוספה לסל",
    movesToNextFriday: false,
    max: stock,
  };
}

/** The Friday an order is for: the one asked for if allowed, else the first allowed. */
export function pickFriday(week: SiteWeek, wanted: string | null | undefined): string | null {
  if (!wanted) return week.fridays[0] ?? null;
  return week.fridays.includes(wanted) ? wanted : null;
}

/**
 * After "נשלח לספק" until Thursday the website sells from the whole supplier
 * order (ordered − sold, docs/stock-plan.md §6), not from one stall's share
 * of Thursday's split: the stalls get what is left. On Friday each stall's
 * own stock counts.
 */
export function sellsFromWholeOrder(phase: SitePhase): boolean {
  return phase === "live";
}

/** What the website offers of one bouquet, by part of the week. */
export function siteStock(
  phase: SitePhase,
  p: { live: number; stallFree: Record<string, number>; deliveryFree: number; orderable: number },
  stallIds: string[],
): { orderable: number; delivery: number; stalls: Record<string, number> } {
  if (sellsFromWholeOrder(phase)) {
    const all = Math.max(0, p.live);
    return { orderable: all, delivery: all, stalls: Object.fromEntries(stallIds.map((id) => [id, all])) };
  }
  return {
    orderable: p.orderable,
    delivery: p.deliveryFree,
    stalls: Object.fromEntries(stallIds.map((id) => [id, p.stallFree[id] ?? 0])),
  };
}
