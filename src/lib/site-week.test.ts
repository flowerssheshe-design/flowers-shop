import { describe, expect, it } from "vitest";
import { LOW_STOCK, cardState, nextFriday, pickFriday, sitePhase, siteStock, siteWeek, stockLimited } from "@/lib/site-week";
import { orderableFridays, weekOrdersOr } from "@/lib/staff/order-week";

// Sunday 2026-12-06 → Friday 2026-12-11.
const SUNDAY = "2026-12-06";

describe("the website by part of the week (stock plan §5.1)", () => {
  it("picks the part of the week", () => {
    expect(sitePhase({ mode: "preorder", weekday: 2, stallsDone: false })).toBe("preorder");
    expect(sitePhase({ mode: "realtime", weekday: 3, stallsDone: false })).toBe("live");
    expect(sitePhase({ mode: "realtime", weekday: 5, stallsDone: false })).toBe("friday");
    expect(sitePhase({ mode: "realtime", weekday: 5, stallsDone: true })).toBe("closed");
    expect(sitePhase({ mode: "realtime", weekday: 6, stallsDone: false })).toBe("closed");
  });

  it("offers this Friday and 3 more; after the stalls closed, only later ones", () => {
    expect(siteWeek(SUNDAY, "preorder", 3).fridays).toEqual(["2026-12-11", "2026-12-18", "2026-12-25", "2027-01-01"]);
    const closed = siteWeek(SUNDAY, "closed", 3);
    expect(closed.fridays).toEqual(["2026-12-18", "2026-12-25", "2027-01-01"]);
    expect(nextFriday(closed)).toBe("2026-12-18");
    expect(orderableFridays(SUNDAY, true, 3)).toEqual(siteWeek(SUNDAY, "live", 3).fridays);
  });

  it("for now only this Friday: nothing after the stalls closed, and sold out is sold out", () => {
    expect(siteWeek(SUNDAY, "preorder").fridays).toEqual(["2026-12-11"]);
    expect(siteWeek(SUNDAY, "closed").fridays).toEqual([]);
    expect(orderableFridays(SUNDAY, true)).toEqual(["2026-12-11"]);
    expect(pickFriday(siteWeek(SUNDAY, "live"), "2026-12-18")).toBeNull();
    expect(cardState(siteWeek(SUNDAY, "live"), "2026-12-11", 0)).toMatchObject({ soldOut: true, movesToNextFriday: false, max: 0 });
    expect(cardState(siteWeek(SUNDAY, "live"), "2026-12-11", 3)).toMatchObject({ soldOut: false, left: 3 });
  });

  it("counts stock only for this Friday once the supplier order was sent", () => {
    const live = siteWeek(SUNDAY, "live", 3);
    expect(stockLimited(live, "2026-12-11")).toBe(true);
    expect(stockLimited(live, "2026-12-18")).toBe(false);
    expect(stockLimited(siteWeek(SUNDAY, "preorder", 3), "2026-12-11")).toBe(false);
  });

  it("before 'נשלח': 'להזמנה לשישי' and no number", () => {
    const s = cardState(siteWeek(SUNDAY, "preorder", 3), "2026-12-11", 0);
    expect(s).toMatchObject({ soldOut: false, left: null, note: "להזמנה לשישי", max: null });
  });

  it("live: a number only when few are left", () => {
    const w = siteWeek(SUNDAY, "live", 3);
    expect(cardState(w, "2026-12-11", 20)).toMatchObject({ left: null, note: "זמין", max: 20 });
    expect(cardState(w, "2026-12-11", LOW_STOCK)).toMatchObject({ left: LOW_STOCK });
    expect(cardState(w, "2026-12-11", 3)).toMatchObject({ left: 3 });
  });

  it("sold out is a soft tag and the button goes to next Friday", () => {
    const s = cardState(siteWeek(SUNDAY, "live", 3), "2026-12-11", 0);
    expect(s).toMatchObject({ soldOut: true, note: "אזל לשבוע הזה", button: "הוספה לסל · לשישי הבא", movesToNextFriday: true });
    expect(cardState(siteWeek(SUNDAY, "friday", 3), "2026-12-11", 0).note).toBe("אזל להיום");
  });

  it("a cart for a later Friday has no limit", () => {
    const s = cardState(siteWeek(SUNDAY, "live", 3), "2026-12-18", 0);
    expect(s).toMatchObject({ soldOut: false, note: "לשישי 18.12", max: null, movesToNextFriday: false });
  });

  it("accepts only a Friday on the list", () => {
    const w = siteWeek(SUNDAY, "live", 3);
    expect(pickFriday(w, null)).toBe("2026-12-11");
    expect(pickFriday(w, "2027-01-01")).toBe("2027-01-01");
    expect(pickFriday(w, "2027-01-08")).toBeNull();
    expect(pickFriday(siteWeek(SUNDAY, "closed", 3), "2026-12-11")).toBeNull();
  });
});

describe("orders of a week by Friday", () => {
  it("takes orders for this Friday, and orders without one made in the window", () => {
    const f = weekOrdersOr({ from: "2026-12-05T21:00:00.000Z", to: "2026-12-12T21:00:00.000Z" }, "2026-12-11");
    expect(f).toBe(
      'and(for_friday.is.null,created_at.gte."2026-12-05T21:00:00.000Z",created_at.lt."2026-12-12T21:00:00.000Z"),for_friday.eq.2026-12-11',
    );
  });
});

describe("what the website offers (stock plan §6)", () => {
  const p = { live: 5, stallFree: { a: 2, b: 1 }, deliveryFree: 2, orderable: 2 };

  it("after 'נשלח' until Thursday: the whole order, not one stall's share", () => {
    expect(siteStock("live", p, ["a", "b"])).toEqual({ orderable: 5, delivery: 5, stalls: { a: 5, b: 5 } });
    expect(siteStock("live", { ...p, live: -1 }, ["a"]).orderable).toBe(0);
  });

  it("Friday: what each stall still has", () => {
    expect(siteStock("friday", p, ["a", "b", "c"])).toEqual({ orderable: 2, delivery: 2, stalls: { a: 2, b: 1, c: 0 } });
  });
});
