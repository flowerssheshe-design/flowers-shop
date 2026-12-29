// Friday, step by step (owner's plan, 2026-12-28): the ops manager counts what
// came, takes care of orders that can't be filled, splits, watches the stalls
// and sums up the day. Pure rules, shared by the API, the screens and the tests.

import { israelTimeToDate } from "@/lib/staff/week";
import type { OrderItem } from "@/lib/staff/ops/types";
import { expectedLeft, spreadTotal, type ClosingLine } from "./closing";

// ---------- The steps ----------

export type StepKey = "arrivals" | "orders" | "split" | "deliver" | "live" | "summary";
export const STEPS: StepKey[] = ["arrivals", "orders", "split", "deliver", "live", "summary"];

/** The step to open: the first one that isn't done. All done: none. */
export function currentStep(done: Record<StepKey, boolean>): StepKey | null {
  return STEPS.find((k) => !done[k]) ?? null;
}

/** Where today is against the week's Friday. */
export type DayPhase = "before" | "friday" | "after";
export function dayPhase(friday: string, today: string): DayPhase {
  return today < friday ? "before" : today === friday ? "friday" : "after";
}

// ---------- Orders that can't be filled ----------

export type MissingOrder = {
  id: string;
  customer_name: string;
  customer_phone: string;
  created_at: string;
  status: string;
  payment_method: string | null;
  total_amount: number;
  items: { productId: string; title: string; qty: number; price: number }[];
  /** How many of the missing bouquet are in it. */
  qty: number;
  delivery: boolean;
  stall_name: string | null;
  /** Its bouquets are kept in the stock, so taking them off covers the shortage. */
  holds: boolean;
};

/**
 * Who is left without a bouquet: the first to order get theirs, so the latest
 * orders are the ones to call, just enough of them to cover what is missing.
 */
export function splitMissing<O extends Pick<MissingOrder, "created_at" | "qty" | "holds">>(orders: O[], short: number): { call: O[]; rest: O[] } {
  const latest = [...orders].sort((a, b) => Number(b.holds) - Number(a.holds) || b.created_at.localeCompare(a.created_at));
  const call: O[] = [];
  let left = short;
  for (const o of latest) {
    if (left <= 0) break;
    call.push(o);
    left -= o.qty;
  }
  const picked = new Set(call);
  return { call, rest: orders.filter((o) => !picked.has(o)) };
}

/** Did the customer already send money (Bit / PayBox, checked by whoever approves)? Cash is paid when picking up. */
export function isPaidAhead(o: { status: string; payment_method: string | null }): boolean {
  return (o.status === "approved" || o.status === "completed") && (o.payment_method === "bit" || o.payment_method === "paybox");
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Taking `n` missing bouquets off an order. Nothing else in it: the whole order
 * goes (with its delivery fee). Otherwise only their price comes off the total.
 */
export function takeOff(
  o: { items: OrderItem[]; total_amount: number },
  productId: string,
  n: number,
): { items: OrderItem[]; total: number; amount: number; whole: boolean } {
  let left = n;
  let worth = 0;
  const items: OrderItem[] = [];
  for (const it of o.items) {
    const off = it.productId === productId ? Math.min(left, it.qty) : 0;
    left -= off;
    worth += off * it.price;
    if (it.qty - off > 0) items.push({ ...it, qty: it.qty - off });
  }
  if (items.length === 0) return { items: [], total: 0, amount: r2(o.total_amount), whole: true };
  const amount = r2(Math.min(o.total_amount, worth));
  return { items, total: r2(o.total_amount - amount), amount, whole: false };
}

/** `n` of the missing bouquet become another one, at the price the customer was given. */
export function replaceIn(items: OrderItem[], productId: string, n: number, to: { id: string; title: string }): OrderItem[] {
  let left = n;
  const out: OrderItem[] = [];
  const add = (it: OrderItem) => {
    const same = out.find((x) => x.productId === it.productId && x.price === it.price);
    if (same) same.qty += it.qty;
    else out.push({ ...it });
  };
  for (const it of items) {
    const off = it.productId === productId ? Math.min(left, it.qty) : 0;
    left -= off;
    if (it.qty - off > 0) add({ ...it, qty: it.qty - off });
    if (off > 0) add({ ...it, productId: to.id, title: to.title, qty: off });
  }
  return out;
}

/** The message to a customer whose bouquet didn't come. They choose, nothing is decided for them. */
export function missingText(name: string, title: string): string {
  const first = name.trim().split(" ")[0] || name;
  return `היי ${first}, כאן "לתת מהלב" 🌸\nלצערנו ${title} לא הגיע אלינו היום. אפשר להחליף לזר אחר, או להחזיר לך את הכסף. מה עדיף לך?`;
}

// ---------- The split, after a save whose answer got lost ----------

export type Amounts = Record<string, Record<string, number>>;

/**
 * After the lock a save moves bouquets by the difference from what was seen. If
 * the answer was lost we can't tell whether it was done: compare with a fresh
 * load, and keep only the changes that are still missing. `tried` is what that
 * save asked for, when the numbers were changed again since (also back to `seen`).
 */
export function resumeAmounts(seen: Amounts, want: Amounts, fresh: Amounts, tried: Amounts = want): Amounts {
  const out: Amounts = {};
  for (const [pid, row] of Object.entries(fresh)) {
    out[pid] = { ...row };
    for (const [sid, now] of Object.entries(row)) {
      const w = want[pid]?.[sid];
      const s = seen[pid]?.[sid];
      if (w === undefined || s === undefined) continue;
      const t = tried[pid]?.[sid] ?? s;
      // The lost save was done: only what changed after it is missing.
      const from = Math.abs(now - t) < Math.abs(now - s) ? t : s;
      out[pid][sid] = Math.max(0, now + (w - from));
    }
  }
  return out;
}

/** New numbers came from the server while some were being changed: the same change, on top of the new numbers. */
export function rebaseAmounts(base: Amounts, want: Amounts, fresh: Amounts): Amounts {
  const out: Amounts = {};
  for (const [pid, row] of Object.entries(fresh)) {
    out[pid] = {};
    for (const [sid, n] of Object.entries(row)) out[pid][sid] = Math.max(0, n + (want[pid]?.[sid] ?? 0) - (base[pid]?.[sid] ?? 0));
  }
  return out;
}

/** Only the bouquets whose numbers changed. */
export function changedAmounts(base: Amounts, want: Amounts): Amounts {
  return Object.fromEntries(Object.entries(want).filter(([pid, row]) => Object.entries(row).some(([sid, n]) => n !== (base[pid]?.[sid] ?? 0))));
}

// ---------- The customers' orders at the stalls ----------

/** open = not approved yet, waiting = ready at the stall, courier = on its way, done = the customer has it. */
export type OrderState = "open" | "waiting" | "courier" | "done";
export type DeskOrder = {
  id: string;
  stall_id: string | null;
  customer_name: string;
  customer_phone: string;
  items: { title: string; qty: number }[];
  delivery: boolean;
  state: OrderState;
  address: string | null;
  notes: string | null;
  /** Cash still to take from the customer; 0 = paid another way. */
  collect: number;
};

/** What each state is called. */
export const ORDER_STATE: Record<OrderState, [pickup: string, delivery: string]> = {
  waiting: ["מחכה ללקוח", "מחכה לשליח"],
  open: ["מחכה לאישור תשלום", "מחכה לאישור תשלום"],
  courier: ["", "בדרך ללקוח"],
  done: ["נאספה ✓", "נמסרה ✓"],
};

/** Where an order is, from what the seller and the courier marked. */
export function orderState(o: { status: string; delivery: boolean; courier_took_at?: unknown }): OrderState {
  if (o.status === "completed") return "done";
  if (o.status !== "approved") return "open";
  return o.delivery && o.courier_took_at ? "courier" : "waiting";
}

const RANK: Record<OrderState, number> = { waiting: 0, open: 1, courier: 2, done: 3 };

/** The ones that still wait come first. */
export const sortOrders = (list: readonly DeskOrder[]): DeskOrder[] =>
  [...list].sort((a, b) => RANK[a.state] - RANK[b.state] || a.customer_name.localeCompare(b.customer_name, "he"));

/** One stall's orders: the ones that still wait first; `out` = left the stall (with the customer or the courier). */
export function ordersAt(orders: DeskOrder[], stallId: string | null): { list: DeskOrder[]; total: number; out: number; left: number } {
  const list = sortOrders(orders.filter((o) => o.stall_id === stallId));
  const out = list.filter((o) => o.state === "done" || o.state === "courier").length;
  return { list, total: list.length, out, left: list.length - out };
}

// ---------- Closing on time ----------

/** "14:00:00" (database) or "14:00" → "14:00"; anything else → null. */
export function hhmm(v: unknown): string | null {
  const m = /^(\d{2}):(\d{2})/.exec(String(v ?? ""));
  return m ? `${m[1]}:${m[2]}` : null;
}

/** Whole minutes until closing (negative = past it). null: no closing time set. */
export function minutesToClose(friday: string, closesAt: string | null | undefined, now: Date): number | null {
  const t = hhmm(closesAt);
  if (!t) return null;
  const at = israelTimeToDate(friday, Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)));
  return Math.ceil((at.getTime() - now.getTime()) / 60_000);
}

/** "עוד שעה ו-10 דקות" / "עוד 12 דקות" / "הגיע הזמן לסגור". Only shown from 3 hours before. */
export function countdownText(minutes: number | null): string | null {
  if (minutes === null || minutes > 180) return null;
  if (minutes <= 0) return "הגיע הזמן לסגור";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const mins = m === 1 ? "דקה" : `${m} דקות`;
  if (h === 0) return `סוגרים בעוד ${mins}`;
  const hours = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
  return m === 0 ? `סוגרים בעוד ${hours}` : `סוגרים בעוד ${hours} ו-${mins}`;
}

/** When a stall closes: the end of the last seller's shift there (the owner sets it in the schedule). */
export function closingTime(shiftEnds: (string | null | undefined)[]): string | null {
  const ends = shiftEnds.map(hhmm).filter((x): x is string => x !== null).sort();
  return ends[ends.length - 1] ?? null;
}

/** The reminder a stall is due: 1 at closing time, 2 a quarter of an hour later, 0 = nothing (also long after). */
export function reminderDue(minutesLeft: number | null, sent: number): 0 | 1 | 2 {
  if (minutesLeft === null || minutesLeft > 0 || minutesLeft < -120) return 0;
  const stage = minutesLeft <= -15 ? 2 : 1;
  return stage > sent ? stage : 0;
}

export function closingReminderText(stallName: string, closesAt: string, stage: 1 | 2): { title: string; body: string } {
  return stage === 1
    ? { title: `הגיע הזמן לסגור את ${stallName}`, body: "סופרים מה נשאר ואת הקופה, ולוחצים \"סגרתי דוכן\"." }
    : { title: `${stallName} עוד פתוח`, body: `היינו אמורים לסגור ב-${closesAt}. סופרים מה נשאר ואת הקופה וסוגרים.` };
}

// ---------- The day's summary ----------

export const LEFT_TO = {
  needy: "הזרים שנשארו: למשפחות נזקקות",
  workers: "הזרים שנשארו: למשפחות העובדים",
} as const;
export type LeftTo = keyof typeof LEFT_TO;

/** One text on the closing (gap_note): where the leftovers went, and what the manager wrote. */
export function joinNote(to: LeftTo | null, note: string): string {
  return [to ? LEFT_TO[to] : "", note.trim()].filter(Boolean).join(" · ");
}
export function splitNote(saved: string | null | undefined): { to: LeftTo | null; note: string } {
  const parts = String(saved ?? "").split(" · ").filter((p) => p && p !== "נסגר יחד לכל הדוכנים");
  const to = (Object.keys(LEFT_TO) as LeftTo[]).find((k) => parts.includes(LEFT_TO[k])) ?? null;
  return { to, note: parts.filter((p) => !to || p !== LEFT_TO[to]).join(" · ") };
}

type DayStall = {
  stall: { id: string };
  lines: ClosingLine[];
  cashExpected: number;
  saved: { cash_counted: number | null; donated: Record<string, number>; closed_at?: string } | null;
};
type DaySeller = Record<string, { left: Record<string, number>; cash: number | null; openingCash?: number | null; at?: string } | undefined>;

export type DayStart = {
  /** One line per bouquet that was at any stall today; `expected` by the sales, `left` as counted. */
  products: { id: string; title: string; left: number; expected: number }[];
  cash: number;
  cashExpected: number;
  own: Record<string, { left: Record<string, number>; cash: number; brought: Record<string, number> }>;
};

const shekels = (x: number) => Math.round(x * 100) / 100;

/** A seller who opened without writing the change in the till: the amount the manager set for the stall counts. */
export function withFloats<S extends { openingCash: number | null }>(seller: Record<string, S>, plans: Record<string, { cash_float: number | null } | undefined>): Record<string, S> {
  return Object.fromEntries(Object.entries(seller).map(([id, s]) => [id, { ...s, openingCash: s.openingCash ?? plans[id]?.cash_float ?? null }]));
}

/** What a seller took in: the till they counted without the change that was put in when opening. */
export function takingsOf(seller: DaySeller[string]): number | null {
  if (!seller || seller.cash === null || seller.cash === undefined) return null;
  return Math.max(0, shekels(seller.cash - (seller.openingCash ?? 0)));
}

/** Did the seller count after the manager approved the day? */
export const countedLate = (saved: { closed_at?: string } | null | undefined, seller: DaySeller[string] | undefined): boolean =>
  Boolean(saved?.closed_at && seller?.at && seller.at > saved.closed_at);

/**
 * The day's summary, filled in: each stall's own numbers (what was approved
 * before, else what its seller counted, else what the sales say), added up.
 */
export function dayStart(stalls: (Omit<DayStall, "lines"> & { lines: (ClosingLine & { title: string })[] })[], seller: DaySeller): DayStart {
  const products = new Map<string, DayStart["products"][number]>();
  const own: DayStart["own"] = {};
  for (const s of stalls) {
    // Counted after the day was approved: the newer count is the right one, and the day is approved again.
    const saved = countedLate(s.saved, seller[s.stall.id]) ? null : s.saved;
    const mine = (own[s.stall.id] = {
      left: {} as Record<string, number>,
      cash: saved?.cash_counted ?? takingsOf(seller[s.stall.id]) ?? s.cashExpected,
      brought: {} as Record<string, number>,
    });
    for (const l of s.lines) {
      const expected = expectedLeft(l);
      const left = saved?.donated[l.product_id] ?? seller[s.stall.id]?.left[l.product_id] ?? expected;
      mine.left[l.product_id] = left;
      mine.brought[l.product_id] = l.dropped + l.transfers_in;
      const p = products.get(l.product_id) ?? { id: l.product_id, title: l.title, left: 0, expected: 0 };
      products.set(l.product_id, { ...p, left: p.left + left, expected: p.expected + expected });
    }
  }
  return {
    products: Array.from(products.values()),
    cash: shekels(Object.values(own).reduce((a, o) => a + o.cash, 0)),
    cashExpected: shekels(stalls.reduce((a, s) => a + s.cashExpected, 0)),
    own,
  };
}

/** The totals the manager approved, back to the stalls: each keeps its own number, only the change is spread. */
export function spreadDay(day: DayStart, left: Record<string, number>, cash: number | null): Record<string, { left: Record<string, number>; cash: number | null }> {
  const ids = Object.keys(day.own);
  const out = Object.fromEntries(ids.map((id) => [id, { left: { ...day.own[id].left }, cash: null as number | null }]));
  for (const p of day.products) {
    const at = ids.filter((id) => p.id in day.own[id].left);
    const spread = spreadTotal(
      Object.fromEntries(at.map((id) => [id, day.own[id].left[p.id]])),
      left[p.id] ?? p.left,
      Object.fromEntries(at.map((id) => [id, day.own[id].brought[p.id]])),
    );
    for (const id of at) out[id].left[p.id] = spread[id];
  }
  if (cash !== null) {
    const spread = spreadTotal(Object.fromEntries(ids.map((id) => [id, day.own[id].cash])), cash);
    for (const id of ids) out[id].cash = spread[id];
  }
  return out;
}

/** "HH:MM" of an instant, Israel time. */
export function clockOf(at: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}
