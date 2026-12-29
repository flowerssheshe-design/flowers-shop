import { describe, expect, it } from "vitest";
import { isValidPinFormat } from "@/lib/staff/pin";
import { SHOP_NAME } from "@/lib/shop";
import { approvedText, checkJoin, cleanJobs, cleanName, isEasyPin, joinErrors, joinShareText, joinUrl } from "./join";
import { missing064 } from "./m064";

const good = { full_name: " נועה   לוי ", phone: "+972 50-123-4567", work_types: ["folder", "stall_seller", "folder"], pin: "2580", pin_confirm: "2580" };

describe("the sign-up form", () => {
  it("cleans a good sign-up", () => {
    expect(checkJoin(good)).toEqual({
      ok: true,
      data: { full_name: "נועה לוי", phone: "0501234567", work_types: ["stall_seller", "folder"], pin: "2580" },
    });
  });
  it("says what is missing, one line per field", () => {
    expect(Object.keys(joinErrors({}))).toEqual(["name", "phone", "jobs", "pin"]);
    expect(checkJoin(null)).toEqual({ ok: false, error: "כתבו שם מלא" });
    expect(checkJoin("x" as never).ok).toBe(false);
  });
  it("a real name, not only signs or numbers", () => {
    for (const full_name of ["", "א", "12345", "--", 5]) expect(joinErrors({ ...good, full_name }).name).toBeTruthy();
    expect(joinErrors({ ...good, full_name: "א".repeat(61) }).name).toBe("השם ארוך מדי");
    expect(cleanName("נו\u202Eעה\n<b>")).toBe("נו עה <b>");
  });
  it("a mobile phone only", () => {
    for (const phone of ["", "123", "08-6551234", "05012345678", "050123456", 501234567]) expect(joinErrors({ ...good, phone }).phone).toBeTruthy();
    expect(joinErrors({ ...good, phone: "050-123 4567" })).toEqual({});
  });
  it("jobs: only the known ones; a role is never one", () => {
    expect(cleanJobs(["owner", "ops_manager", "courier", "courier", 3, null])).toEqual(["courier"]);
    expect(cleanJobs("courier")).toEqual([]);
    expect(joinErrors({ ...good, work_types: ["owner"] }).jobs).toBeTruthy();
  });
  it("the code: 4 to 8 digits, the same twice", () => {
    for (const pin of ["", "123", "123456789", "25a0", "2580 ", "٢٥٨٠"]) {
      expect(joinErrors({ ...good, pin, pin_confirm: pin }).pin).toBeTruthy();
      expect(isValidPinFormat(pin)).toBe(false);
    }
    expect(joinErrors({ ...good, pin_confirm: "2581" }).confirm).toBeTruthy();
  });
  it("the code: not one that is easy to guess", () => {
    for (const pin of ["0000", "1234", "4321", "56789", "11111111"]) expect(isEasyPin(pin)).toBe(true);
    for (const pin of ["2580", "1357", "1123", "9012"]) expect(isEasyPin(pin)).toBe(false);
    expect(isEasyPin("4567", "0501234567")).toBe(true);
    expect(joinErrors({ ...good, pin: "0123", pin_confirm: "0123" }).pin).toBeTruthy();
  });
});

describe("sharing the link", () => {
  it("one slash, and the shop's full name", () => {
    expect(joinUrl("https://x.co/")).toBe("https://x.co/join");
    expect(joinShareText("https://x.co")).toContain(SHOP_NAME);
    expect(joinShareText("https://x.co")).toContain("https://x.co/join");
    expect(approvedText("נועה לוי", "https://x.co/")).toMatch(/^היי נועה,[^]*https:\/\/x\.co\/staff\/login$/);
  });
});

describe("migration 064 not run", () => {
  it("a missing table, by code or by message", () => {
    expect(missing064({ code: "PGRST205", message: "" })).toBe(true);
    expect(missing064({ message: 'relation "public.work_requests" does not exist' })).toBe(true);
  });
  it("not a refused value or a phone that already waits", () => {
    expect(missing064(null)).toBe(false);
    expect(missing064({ code: "23514", message: 'new row for relation "worker_applications" violates check constraint' })).toBe(false);
    expect(missing064({ code: "23505", message: "uq_worker_applications_open_phone" })).toBe(false);
  });
});
