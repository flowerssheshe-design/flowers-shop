import { describe, expect, it } from "vitest";
import { payToSend, stallsOdd, supplierOdd, weekPhase } from "./week-now";

const line = (title: string, ordered: number, received: number | null, unit_cost: number | null = 20) => ({ product_id: title, title, ordered, received, unit_cost });
const stall = (name: string, over: Partial<Parameters<typeof stallsOdd>[0][number]> = {}) => ({ id: name, name, opened: true, start: "09:00", cashGap: null, ...over });

it("the part of the week", () => {
  expect(["2026-12-27", "2026-12-31", "2027-01-01", "2027-01-02"].map((d) => weekPhase("2026-12-27", d))).toEqual(["before", "before", "friday", "after"]);
});

describe("what is out of the ordinary with the supplier", () => {
  it("as ordered and paid in full: nothing", () => {
    expect(supplierOdd({ paid: 400, lines: [line("ורדים", 20, 20)] })).toEqual([]);
    expect(supplierOdd({ paid: null, lines: [line("ורדים", 20, null)] })).toEqual([]);
    expect(supplierOdd(null)).toEqual([]);
  });
  it("fewer, more and never ordered", () => {
    expect(supplierOdd({ paid: null, lines: [line("ורדים", 20, 18), line("חמניות", 0, 5)] }).map((o) => o.title)).toEqual(["ורדים: הגיעו 18 במקום 20", "חמניות: הגיעו 5 שלא הוזמנו"]);
    const [less] = supplierOdd({ paid: null, lines: [line("ורדים", 20, 18), line("חמניות", 10, 5)] });
    expect(less.title).toBe("הגיע פחות מ-2 סוגי זרים");
    expect(less.lines).toHaveLength(2);
  });
  it("paid against what came, not what was ordered", () => {
    expect(supplierOdd({ paid: 400, lines: [line("ורדים", 20, 18)] }).at(-1)!.title).toBe("שולם לספק ₪40 יותר ממה שצריך");
    expect(supplierOdd({ paid: 300, lines: [line("ורדים", 20, 20)] }).at(-1)!.title).toBe("שולם לספק ₪100 פחות ממה שצריך");
    // A bouquet without a price: the sum means nothing.
    expect(supplierOdd({ paid: 300, lines: [line("ורדים", 20, 20), line("חמניות", 5, 5, null)] })).toEqual([]);
  });
});

describe("what is out of the ordinary at the stalls", () => {
  it("late only 20 minutes after its hour, and never without an hour", () => {
    const closed = [stall("פינתי", { opened: false }), stall("צפון", { opened: false, start: null })];
    expect(stallsOdd(closed, "09:19")).toEqual([]);
    expect(stallsOdd(closed, "09:20").map((o) => o.title)).toEqual(["פינתי עוד לא נפתח"]);
  });
  it("till, count and what ran out; several of a kind are one line", () => {
    expect(stallsOdd([stall("א", { cashGap: -30, leftGap: 2, out: ["ורדים"] })], "12:00").map((o) => o.title)).toEqual(["א: חסרים ₪30 בקופה", "א: חסרים 2 זרים בסגירה", "א: נגמר ורדים"]);
    const many = stallsOdd(Array.from({ length: 20 }, (_, i) => stall(`דוכן ${i}`, { cashGap: 5, out: ["ורדים", "חמניות"] })), "12:00");
    expect(many.map((o) => [o.title, o.lines?.length])).toEqual([["הקופה לא מתאימה ב-20 דוכנים", 20], ["נגמרו זרים ב-20 דוכנים", 20]]);
  });
});

it("the pay to send is of the last Friday, only from the day after it, and until it is paid", () => {
  const weeks = [
    { weekStart: "2026-12-27", left: 550 },
    { weekStart: "2026-12-20", left: 0 },
    { weekStart: "2026-12-06", left: 50 },
  ];
  // Before Friday and on it: last Friday was paid, and a leftover of an older week is not a task.
  expect(payToSend(weeks, "2026-12-30")).toBeNull();
  expect(payToSend(weeks, "2027-01-01")).toBeNull();
  expect(payToSend(weeks, "2027-01-02")?.left).toBe(550);
  // The next week too, as long as it was not all paid.
  expect(payToSend([{ weekStart: "2027-01-03", left: 300 }, ...weeks], "2027-01-05")?.weekStart).toBe("2026-12-27");
  expect(payToSend([], "2027-01-05")).toBeNull();
});
