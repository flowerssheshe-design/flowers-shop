import { describe, expect, it } from "vitest";
import { buildPayContext } from "@/lib/staff/pay-context";
import { SHOP_NAME } from "@/lib/shop";
import { countsForPay, isOwnOrder, LINK_PAY_START_WEEK } from "./link-pay";
import { linkShareText, linkStats, linkUrl, orderWeek, type LinkOrder } from "./link-stats";

const me = { id: "e1", role: "customer_manager", roles: ["customer_manager"], pay_type: null, pay_rate: null, order_pay: 5, phone: "050-1234567" };
const W = LINK_PAY_START_WEEK;
const order = (over: Partial<LinkOrder> = {}): LinkOrder => ({ tracking_link_id: "L1", created_at: "2026-12-28T10:00:00Z", for_friday: null, status: "completed", customer_phone: "0529999999", ...over });
const stats = (orders: LinkOrder[], over = {}) => linkStats({ employee: me, linkIds: ["L1"], orders, ctx: undefined, weekStart: W, ...over });

describe("the worker's own order", () => {
  it("is known by the phone, however it is written", () => {
    expect(isOwnOrder("0501234567", "+972 50-123-4567")).toBe(true);
    expect(isOwnOrder("0501234567", "0501234568")).toBe(false);
    for (const x of [null, "", "abc"]) expect(isOwnOrder(x, x)).toBe(false);
  });
  it("doesn't count from the first week of the rule; earlier weeks stay as they were", () => {
    expect(countsForPay(W, "0501234567", "0501234567")).toBe(false);
    expect(countsForPay("2026-12-20", "0501234567", "0501234567")).toBe(true);
    expect(countsForPay(W, "0501234567", null)).toBe(true);
  });
});

describe("my link's numbers", () => {
  it("only completed orders through my link, this week and in all", () => {
    const s = stats([
      order(),
      order({ created_at: "2026-12-27T00:30:00Z" }),
      order({ for_friday: "2026-12-25" }), // last week
      order({ tracking_link_id: "L2" }), // someone else's
      order({ status: "cancelled" }),
      order({ customer_phone: "+972501234567" }), // my own
      order({ status: "approved", for_friday: "2027-01-08" }),
      order({ status: "pending_payment", customer_phone: "0501234567" }),
    ]);
    expect(s).toEqual({ rate: 5, week: { orders: 2, earned: 10 }, all: { orders: 3, earned: 15 }, waiting: 1, coming: 0 });
  });
  it("a forgotten mark: an approved order counts once its Friday is over, also after the week was archived", () => {
    const o = order({ status: "approved", for_friday: "2027-01-01" });
    expect(stats([o], { today: "2027-01-01" })).toMatchObject({ week: { orders: 0, earned: 0 }, waiting: 1 });
    expect(stats([o], { today: "2027-01-02" })).toMatchObject({ week: { orders: 1, earned: 5 }, waiting: 0 });
    const kept = (was: string | null, over = {}) => ({ ...o, status: "archived", status_before_archive: was, ...over });
    const later = { today: "2027-01-05", weekStart: "2027-01-03" };
    expect(stats([kept("approved"), kept("completed"), kept("pending_payment"), kept(null)], later)).toMatchObject({ all: { orders: 2, earned: 10 }, waiting: 1 });
    // Closed on Friday at 17:00: counts from then, not only from Saturday.
    expect(stats([kept("approved")], { today: "2027-01-01" })).toMatchObject({ week: { orders: 1, earned: 5 }, waiting: 0 });
    // Ordered ahead and archived with the week it was made in: still on its way, then paid.
    expect(stats([kept("approved", { for_friday: "2027-01-08" })], later)).toMatchObject({ all: { orders: 0 }, waiting: 1, coming: 1 });
    // Cancelled, or not paid for: nothing.
    expect(stats([order({ status: "cancelled" }), order({ status: "pending_payment" })], { today: "2027-01-09" }).all.orders).toBe(0);
  });
  it("each week by the rate it had", () => {
    const h = (effective_week: string, order_pay: number) => ({ employee_id: "e1", effective_week, pay_type: null, pay_rate: null, responsibility_pay: null, order_pay });
    const ctx = buildPayContext([h("2026-12-06", 2.5), h(W, 4)], []);
    const s = stats([order(), order({ for_friday: "2026-12-11" }), order({ for_friday: "2026-12-11" }), order({ for_friday: "2026-12-04" })], { ctx });
    expect(s).toMatchObject({ rate: 4, week: { orders: 1, earned: 4 }, all: { orders: 4, earned: 9 } });
  });
  it("no rate, no money, and the orders still show; owners earn nothing", () => {
    expect(stats([order()], { employee: { ...me, order_pay: null } })).toMatchObject({ rate: 0, week: { orders: 1, earned: 0 } });
    expect(stats([order()], { employee: { ...me, roles: ["owner", "customer_manager"] } }).all.earned).toBe(0);
  });
  it("the week is the Friday's, else the day in Israel", () => {
    expect(orderWeek({ created_at: "2026-12-26T23:00:00Z" })).toBe(W);
    expect(orderWeek({ created_at: "2026-12-26T21:00:00Z" })).toBe("2026-12-20");
    expect(orderWeek({ created_at: "2026-12-28T10:00:00Z", for_friday: "2027-01-08" })).toBe("2027-01-03");
  });
});

it("the message has the shop's name and the link", () => {
  const url = linkUrl("https://x.co/", "lev-1234");
  expect(url).toBe("https://x.co/go/lev-1234");
  expect(linkShareText(url)).toContain(SHOP_NAME);
  expect(linkShareText(url).endsWith(url)).toBe(true);
});
