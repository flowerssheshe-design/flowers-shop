import { describe, expect, it } from "vitest";
import { isLateUnpaid, payReminderText, unpaidReminderDue, unpaidReminderText, waitingLabel } from "./unpaid";

const now = new Date("2026-12-27T12:00:00Z"); // Sunday
const o = { status: "pending_payment", payment_method: "bit", created_at: "2026-12-27T08:00:00Z", for_friday: "2027-01-01" };

describe("unpaid orders", () => {
  it("late after 3 hours, only while waiting and until its Friday", () => {
    expect(isLateUnpaid(o, now)).toBe(true);
    expect(isLateUnpaid({ ...o, created_at: "2026-12-27T10:00:00Z" }, now)).toBe(false);
    expect(isLateUnpaid({ ...o, status: "approved" }, now)).toBe(false);
    expect(isLateUnpaid({ ...o, payment_method: "cash" }, now)).toBe(false);
    expect(isLateUnpaid({ ...o, created_at: "2026-12-20T08:00:00Z", for_friday: "2026-12-25" }, now)).toBe(false);
  });
  it("without a Friday it counts until the end of its week", () => {
    expect(isLateUnpaid({ ...o, for_friday: null }, now)).toBe(true);
    expect(isLateUnpaid({ ...o, created_at: "2026-12-24T08:00:00Z", for_friday: null }, now)).toBe(false);
  });
  it("reminds once a day, by day hours, never on Shabbat", () => {
    const at = (weekday: number, hour: number) => ({ weekday, hour, date: "2026-12-27" });
    expect(unpaidReminderDue(at(0, 9), null)).toBe(false);
    expect(unpaidReminderDue(at(0, 10), null)).toBe(true);
    expect(unpaidReminderDue(at(0, 11), "2026-12-27")).toBe(false);
    expect(unpaidReminderDue(at(0, 22), null)).toBe(false);
    expect(unpaidReminderDue(at(5, 8), null)).toBe(true);
    expect(unpaidReminderDue(at(5, 16), null)).toBe(false);
    expect(unpaidReminderDue(at(6, 12), null)).toBe(false);
  });
  it("words", () => {
    expect(waitingLabel(5)).toBe("5 שעות");
    expect(waitingLabel(49)).toBe("יומיים");
    expect(unpaidReminderText(1).title).toBe("הזמנה אחת מחכה לאישור תשלום");
    expect(payReminderText("נועה לוי", "₪155", "https://x/order/abc")).toContain("https://x/order/abc");
    expect(payReminderText("נועה לוי", "₪155", null)).not.toContain("undefined");
  });
});
