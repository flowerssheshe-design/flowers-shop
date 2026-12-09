import { describe, expect, it } from "vitest";
import { EMPTY_PAY_DEFAULTS, defaultPayFor, followersToUpdate, parsePayDefaults, samePay, type PayDefaults } from "./pay-defaults";

const d: PayDefaults = { driver: { pay_type: "per_shift", pay_rate: 350 }, ops_manager: 100, customer_manager: 80, marketing: null, order_pay: 5 };

describe("defaultPayFor", () => {
  it("driver gets the shift rate only; the order pay is the order manager's", () => {
    expect(defaultPayFor({ role: "worker", work_types: ["supply_runner"] }, d)).toEqual({ pay_type: "per_shift", pay_rate: 350, responsibility_pay: null, order_pay: null });
    expect(defaultPayFor({ role: "customer_manager", roles: ["customer_manager"], work_types: [] }, d).order_pay).toBe(5);
  });
  it("managers get the weekly pay of their job, the highest when two", () => {
    expect(defaultPayFor({ role: "ops_manager", roles: ["ops_manager"], work_types: [] }, d).responsibility_pay).toBe(100);
    expect(defaultPayFor({ role: "customer_manager", roles: ["customer_manager"], work_types: [] }, d).responsibility_pay).toBe(80);
    expect(defaultPayFor({ role: "ops_manager", roles: ["ops_manager", "customer_manager"], work_types: [] }, d).responsibility_pay).toBe(100);
  });
  it("sellers get nothing from here (the budget pays them); owners nothing", () => {
    expect(defaultPayFor({ role: "worker", work_types: ["stall_seller"] }, d)).toEqual({ pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: null });
    expect(defaultPayFor({ role: "owner", roles: ["owner"], work_types: ["supply_runner"] }, d).order_pay).toBeNull();
  });
});

describe("followersToUpdate", () => {
  const before = { ...EMPTY_PAY_DEFAULTS };
  const people = [
    { id: "a", role: "worker", work_types: ["supply_runner"], pay: { pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: null } },
    { id: "b", role: "worker", work_types: ["supply_runner"], pay: { pay_type: "per_shift" as const, pay_rate: 400, responsibility_pay: null, order_pay: null } },
  ];
  it("moves those who followed the old defaults, keeps own pay", () => {
    expect(followersToUpdate(people, before, d)).toEqual([{ id: "a", pay: { pay_type: "per_shift", pay_rate: 350, responsibility_pay: null, order_pay: null } }]);
  });
  it("nothing to do when nothing changed for them", () => {
    expect(followersToUpdate(people, d, d)).toEqual([]);
  });
});

describe("parse and compare", () => {
  it("reads saved JSON and ignores junk", () => {
    expect(parsePayDefaults('{"driver":{"pay_type":"hourly","pay_rate":"40"},"order_pay":3}')).toEqual({ ...EMPTY_PAY_DEFAULTS, driver: { pay_type: "hourly", pay_rate: 40 }, order_pay: 3 });
    expect(parsePayDefaults("x")).toEqual(EMPTY_PAY_DEFAULTS);
  });
  it("empty is the same as 0", () => {
    expect(samePay({ pay_type: null, pay_rate: null, responsibility_pay: 0, order_pay: null }, { pay_type: null, pay_rate: 0, responsibility_pay: null, order_pay: 0 })).toBe(true);
  });
});
