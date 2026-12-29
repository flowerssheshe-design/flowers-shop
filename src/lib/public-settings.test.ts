import { describe, expect, it } from "vitest";
import { PUBLIC_SETTING_KEYS, publicSettings } from "./public-settings";

describe("publicSettings", () => {
  it("sends only the shop's own settings", () => {
    expect(
      publicSettings([
        { key: "delivery_fee", value: 10 },
        { key: "pickup_address", value: { value: "רחוב" } },
        { key: "pay_defaults", value: { driver: { pay_rate: 40 } } },
        { key: "push_reminders", value: {} },
        { key: "money_start_date", value: "2026-09-01" },
        { key: "a_future_internal_row", value: 1 },
      ]),
    ).toEqual({ delivery_fee: 10, pickup_address: { value: "רחוב" } });
  });
  it("never lists internal keys", () => {
    for (const k of ["pay_defaults", "push_reminders", "push_reminders_sent", "money_start_date"]) {
      expect(PUBLIC_SETTING_KEYS).not.toContain(k);
    }
    expect(publicSettings(null)).toEqual({});
  });
});
