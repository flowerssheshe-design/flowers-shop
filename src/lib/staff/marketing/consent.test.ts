import { describe, expect, it } from "vitest";
import { adTitle, hasMarketingConsent, isOptOutText, missingAdParts, pushAllowed, wrapAdText } from "./consent";
import { buildCustomerStats, selectRecipients, type OrderRow, type ProfileRow } from "./segments";

const SENDER = { address: "נחל צין 37, ירוחם", phone: "053-2455705", site: "https://shop.example" };

describe("hasMarketingConsent", () => {
  it("needs a real yes: the customer ticked the box, or bought and didn't refuse", () => {
    expect(hasMarketingConsent({ optIn: true, consentAt: "2027-01-01T00:00:00Z", orderCount: 0 })).toBe(true);
    expect(hasMarketingConsent({ optIn: true, orderCount: 1 })).toBe(true);
  });
  it("an older sign-up without a purchase isn't consent (the box was already ticked)", () => {
    expect(hasMarketingConsent({ optIn: true, orderCount: 0 })).toBe(false);
  });
  it("no answer is not consent, and a refusal wins over everything", () => {
    expect(hasMarketingConsent({ optIn: null, orderCount: 5 })).toBe(false);
    expect(hasMarketingConsent({ optIn: undefined, orderCount: 5 })).toBe(false);
    expect(hasMarketingConsent({ optIn: false, consentAt: "2027-01-01T00:00:00Z", orderCount: 5 })).toBe(false);
  });
});

describe("customers and recipients", () => {
  const p = (id: string, over: Partial<ProfileRow> = {}): ProfileRow => ({
    id,
    full_name: id,
    phone: "050-1111111",
    notification_opt_in: true,
    ...over,
  });
  const order = (user_id: string): OrderRow => ({ user_id, customer_phone: null, created_at: "2026-12-01T00:00:00Z", status: "completed" });

  it("a refusal on one account stops messages to the same phone on another", () => {
    const stats = buildCustomerStats(
      [p("a"), p("b", { phone: "+972 50 111 1111", notification_opt_in: false }), p("c", { phone: "0502222222" })],
      [order("a"), order("c")],
    );
    expect(selectRecipients(stats, { kind: "all" }, new Date(), 3).map((c) => c.id)).toEqual(["c"]);
  });
  it("signed up and never ordered: only with a recorded consent", () => {
    const stats = buildCustomerStats(
      [p("old"), p("new", { phone: "0503333333", marketing_consent_at: "2027-01-02T00:00:00Z" })],
      [],
    );
    expect(selectRecipients(stats, { kind: "never_ordered" }, new Date(), 3).map((c) => c.id)).toEqual(["new"]);
  });
});

describe("isOptOutText", () => {
  it.each(["הסר", " הסר. ", "הסירו אותי", "נא להסיר", "אנא הסירו אותי מהרשימה", "תסירו אותי בבקשה", "STOP", "Stop promotions", "\u200fהסר\u200f", "אני לא רוצה לקבל הודעות", "לא מעוניינת לקבל פרסומות", "לא מעוניין בפרסומות", "תפסיקו לשלוח לי הודעות"])(
    "%s stops messages",
    (t) => expect(isOptOutText(t)).toBe(true),
  );
  it.each(["", null, "ביטול", "אני רוצה לבטל את ההזמנה", "אפשר להסיר את הפתק מהזר?", "להסיר את הסרט מהזר", "תודה רבה!", "לא רוצה ורדים אדומים", "מתי נסגרות ההזמנות?"])(
    "%s doesn't",
    (t) => expect(isOptOutText(t)).toBe(false),
  );
});

describe("what an advertisement carries", () => {
  it("free text: label first, then the sender and how to stop", () => {
    const text = wrapAdText("היי דנה, זרים חדשים!", SENDER);
    expect(text.split("\n")[0]).toBe("פרסומת");
    for (const part of ["לתת מהלב", "נחל צין 37", "053-2455705", 'השיבו "הסר"', "https://shop.example/privacy#messages"]) {
      expect(text).toContain(part);
    }
    expect(missingAdParts(text, SENDER)).toEqual([]);
  });
  it("the label isn't doubled, and an empty text stays empty", () => {
    expect(wrapAdText("*פרסומת* זרים", SENDER).match(/פרסומת/g)).toHaveLength(1);
    expect(wrapAdText("  ", SENDER)).toBe("");
    expect(adTitle("שעות אחרונות")).toBe("פרסומת | שעות אחרונות");
    expect(adTitle("🌸 פרסומת: זרים")).toBe("🌸 פרסומת: זרים");
  });
  it("an approved template says what it is missing", () => {
    expect(missingAdParts("היי {name}, ההזמנות נסגרות", SENDER)).toHaveLength(5);
    expect(missingAdParts('פרסומת\nלתת מהלב, ירוחם, 0532455705\nלהסרה השיבו "הסר"', SENDER)).toEqual([]);
  });
});

describe("pushAllowed", () => {
  const off = new Set(["u"]);
  it("skips devices of customers who had turned messages off", () => {
    expect(pushAllowed({ user_id: "u", created_at: "2026-11-01T00:00:00Z" }, off)).toBe(false);
    expect(pushAllowed({ user_id: "u", created_at: null }, off)).toBe(false);
  });
  it("keeps guests, others, and a later separate choice", () => {
    expect(pushAllowed({ user_id: null }, off)).toBe(true);
    expect(pushAllowed({ user_id: "x", created_at: "2026-11-01T00:00:00Z" }, off)).toBe(true);
    expect(pushAllowed({ user_id: "u", created_at: "2027-02-01T00:00:00Z" }, off)).toBe(true);
  });
});
