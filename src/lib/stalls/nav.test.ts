import { describe, expect, it } from "vitest";
import { wazeUrl } from "./nav";

describe("wazeUrl", () => {
  it("navigates to the written address", () => {
    expect(wazeUrl({ name: "פינתי", location: "אור השחר, ירוחם" })).toBe(
      `https://waze.com/ul?q=${encodeURIComponent("אור השחר, ירוחם")}&navigate=yes`,
    );
  });
  it("gives nothing with no address", () => {
    expect(wazeUrl({ name: "פינתי", location: " " })).toBeNull();
  });
});
