import { describe, expect, it } from "vitest";
import { cancelLinks, formatAddress, formatPhone, mentions, sellerDetails } from "./shop";
import { DEFAULTS } from "./useSystemSettings.types";

describe("shop details", () => {
  it("phones are shown the way people write them", () => {
    expect(formatPhone("05-32455705")).toBe("053-2455705");
    expect(formatPhone("972532455705")).toBe("053-2455705");
    expect(formatPhone("*1234")).toBe("*1234");
    expect(formatPhone(null)).toBe("");
  });
  it("an address gets tidy spaces, and isn't repeated next to a stall at the same place", () => {
    expect(formatAddress("נחל צין 37,ירוחם(ליד הסופר)")).toBe("נחל צין 37, ירוחם (ליד הסופר)");
    expect(formatAddress(null)).toBe("");
    expect(mentions("דוכן א – ירוחם, נחל צין 37 (ליד הסופר)", "נחל צין 37,ירוחם")).toBe(true);
    expect(mentions("דוכן א – נחל צין 3", "נחל צין 37")).toBe(false);
    expect(mentions("דוכן א", "")).toBe(false);
  });
  it("a detail the owner hasn't filled in isn't shown", () => {
    const labels = (s: Parameters<typeof sellerDetails>[0]) => sellerDetails(s).map((d) => d.label);
    expect(labels({ ...DEFAULTS })).not.toContain("מספר עוסק");
    expect(labels({ ...DEFAULTS, business_id_number: "123456789", business_legal_name: "א ב" })).toEqual(
      expect.arrayContaining(["מספר עוסק", "בעל העסק"]),
    );
  });
  it("cancel links: never the placeholder WhatsApp number, and the order number is in the text", () => {
    expect(cancelLinks({ ...DEFAULTS }).map((l) => l.kind)).toEqual(["phone", "email"]);
    const [wa] = cancelLinks({ ...DEFAULTS, whatsapp_number: "0501234567" }, "A17");
    expect(wa.href).toContain("https://wa.me/972501234567?text=");
    expect(decodeURIComponent(wa.href)).toContain("הזמנה מספר A17");
  });
});
