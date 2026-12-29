import { describe, expect, it } from "vitest";
import { cleanPhone, phoneKey, phoneMatches, phoneProblem, tidyPhone } from "@/lib/customer-phone";

describe("phoneProblem", () => {
  it.each(["0501234567", "501234567", "(050) 123.4567", "\u2066+972 50‑123‑4567\u2069", "050-123 4567", "+972 50-123-4567", "972501234567", "00972501234567", "+9720501234567", "\u200e0501234567", "0771234567", "086571234", "08-657-1234"])("accepts %s", (p) =>
    expect(phoneProblem(p)).toBeNull(),
  );
  it.each([
    ["", "empty"],
    ["0505", "short"],
    ["050123456", "short"],
    ["050505005050", "long"],
    ["0865712345", "long"],
    ["1234567890", "invalid"],
    ["0612345678", "long"],
    ["061234567", "invalid"],
    ["05012345ab", "invalid"],
    ["+14155550100", "invalid"],
  ])("refuses %s as %s", (p, why) => expect(phoneProblem(p)).toBe(why));
});

describe("one form for every way of writing", () => {
  it.each(["050-1234567", "+972 50-123-4567", "972501234567", "00972 50 1234567", "501234567", "+972 (0)50-1234567"])("%s", (p) => {
    expect(cleanPhone(p)).toBe("0501234567");
    expect(phoneKey(p)).toBe("0501234567");
  });
  it("keeps what isn't an Israeli number as typed", () => {
    expect(tidyPhone(" +1 415 555 0100 ")).toBe("+1 415 555 0100");
    expect(tidyPhone("https://www.bitpay.co.il/x")).toBe("https://www.bitpay.co.il/x");
  });
  it("finds a customer by any style, or by part of the number", () => {
    for (const q of ["+972 50-123", "0501234567", "4567", "972501234567"]) expect(phoneMatches("050-1234567", q)).toBe(true);
    expect(phoneMatches("972501234567", "0501")).toBe(true);
    expect(phoneMatches("0501234567", "12")).toBe(false);
    expect(phoneMatches("0501234567", "dana")).toBe(false);
  });
});
