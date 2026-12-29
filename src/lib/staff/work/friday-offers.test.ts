import { describe, expect, it } from "vitest";
import { offersFor, usualHours, withPay, type MyRates } from "./friday-offers";

const F = "2027-01-01";
const s = (work_date: string, shift_type: string, start: string, end: string) => ({ work_date, shift_type, start_time: `${start}:00`, end_time: `${end}:00` });
const rates: MyRates = { stall: { type: "hourly", rate: 35 }, courier: { type: "per_shift", rate: 150 }, supply: null, fold: { type: "per_shift", rate: 60 } };

describe("what a Friday is worth", () => {
  it("hours: that Friday's own, else the last one that had the job, else the plan's start", () => {
    const old = [s("2026-12-18", "stall", "07:00", "12:00"), s("2026-12-25", "stall", "08:00", "13:00"), s("2026-12-25", "stall", "08:00", "13:00"), s("2026-12-25", "stall", "07:00", "15:00")];
    expect(usualHours(old, "stall", F)).toEqual({ start: "08:00", end: "13:00" });
    expect(usualHours([...old, s(F, "stall", "09:00", "14:30")], "stall", F)).toEqual({ start: "09:00", end: "14:30" });
    expect(usualHours([...old, s("2027-01-08", "stall", "10:00", "11:00")], "stall", F).start).toBe("08:00");
    expect(usualHours(old, "fold", F)).toEqual({ start: "14:00", end: "16:00" });
  });
  it("by the hour, by the Friday, and nothing promised when no pay is set", () => {
    const o = offersFor(["stall_seller", "courier", "supply_runner", "folder"], rates, [], F);
    expect(o.map((x) => [x.start, x.end, x.amount])).toEqual([["09:00", "14:00", 175], [null, null, 150], ["07:00", "09:00", null], ["14:00", "16:00", 60]]);
  });
  it("in the plan: the saved money wins over the rate", () => {
    const stall = { kind: "stall" as const, label: "צפון", start: "09:00", end: "14:00" };
    const fold = { kind: "fold" as const, label: "פירוק", start: "14:00", end: "16:00" };
    expect(withPay([stall, fold], rates, 175).map((p) => p.amount)).toEqual([175, 60]);
    expect(withPay([stall], rates, 200)[0]).toMatchObject({ rate: null, amount: 200 });
    expect(withPay([stall], rates, 0)[0]).toMatchObject({ rate: { rate: 35 }, amount: null });
    expect(withPay([stall, { ...stall, kind: "courier" }], rates, 90).map((p) => p.amount)).toEqual([null, null]);
  });
});
