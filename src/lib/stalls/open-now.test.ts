import { describe, expect, it } from "vitest";
import { isOpenNow } from "./open-now";

// 2026-12-25 is a Friday, 2026-12-27 a Sunday.
const friday = new Date("2026-12-25T09:00:00Z");
const sunday = new Date("2026-12-27T09:00:00Z");

describe("isOpenNow", () => {
  it("open today counts, a stall nobody closed since Friday does not", () => {
    const s = { is_open: true, opened_at: "2026-12-25T06:30:00Z" };
    expect(isOpenNow(s, friday)).toBe(true);
    expect(isOpenNow(s, sunday)).toBe(false);
    expect(isOpenNow(s, new Date("2027-01-01T06:00:00Z"))).toBe(false);
  });
  it("goes by the Israel date, not UTC", () => {
    // 23:30 UTC on Thursday is already Friday in Israel.
    expect(isOpenNow({ is_open: true, opened_at: "2026-12-24T23:30:00Z" }, friday)).toBe(true);
  });
  it("without an opening time only Friday counts; closed is closed", () => {
    expect(isOpenNow({ is_open: true, opened_at: null }, friday)).toBe(true);
    expect(isOpenNow({ is_open: true }, sunday)).toBe(false);
    expect(isOpenNow({ is_open: false, opened_at: "2026-12-25T06:30:00Z" }, friday)).toBe(false);
  });
});
