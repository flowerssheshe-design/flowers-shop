import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { PUBLIC_SETTING_KEYS } from "@/lib/public-settings";
import { loadPayDefaults } from "@/app/api/staff/payroll/shared";
import { EMPTY_PAY_DEFAULTS, PAY_DEFAULTS_KEY, WEEK_PAY_KEY, courierPayFor, defaultPayFor, followersToUpdate, joinPayDefaults, parsePayDefaults, payDefaultsWrites, samePay, sellerPayFor, type PayDefaults } from "./pay-defaults";

const d: PayDefaults = { driver: { pay_type: "per_shift", pay_rate: 350 }, ops_manager: 100, customer_manager: 80, marketing: null, order_pay: 5 };

describe("defaultPayFor", () => {
  it("driver gets the shift rate, and like every worker the pay per order", () => {
    expect(defaultPayFor({ role: "worker", work_types: ["supply_runner"] }, d)).toEqual({ pay_type: "per_shift", pay_rate: 350, responsibility_pay: null, order_pay: 5 });
    expect(defaultPayFor({ role: "customer_manager", roles: ["customer_manager"], work_types: [] }, d).order_pay).toBe(5);
  });
  it("managers get the weekly pay of their job, the highest when two", () => {
    expect(defaultPayFor({ role: "ops_manager", roles: ["ops_manager"], work_types: [] }, d).responsibility_pay).toBe(100);
    expect(defaultPayFor({ role: "customer_manager", roles: ["customer_manager"], work_types: [] }, d).responsibility_pay).toBe(80);
    expect(defaultPayFor({ role: "ops_manager", roles: ["ops_manager", "customer_manager"], work_types: [] }, d).responsibility_pay).toBe(100);
  });
  it("sellers get only the pay per order from here (the budget pays them); owners nothing", () => {
    expect(defaultPayFor({ role: "worker", work_types: ["stall_seller"] }, d)).toEqual({ pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: 5 });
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
    expect(followersToUpdate(people, before, d)).toEqual([
      { id: "a", pay: { pay_type: "per_shift", pay_rate: 350, responsibility_pay: null, order_pay: 5 } },
      { id: "b", pay: { pay_type: "per_shift", pay_rate: 400, responsibility_pay: null, order_pay: 5 } },
    ]);
  });
  it("a worker with no pay per order gets it when it changes; their own amount, 0 too, stays", () => {
    const pay = (order_pay: number | null) => ({ pay_type: null, pay_rate: null, responsibility_pay: null, order_pay });
    const team = [null, 5, 0, 8].map((n, i) => ({ id: String(i), role: "worker", work_types: ["stall_seller"], pay: pay(n) }));
    expect(followersToUpdate(team, d, { ...d, order_pay: 6 })).toEqual([
      { id: "0", pay: pay(6) },
      { id: "1", pay: pay(6) },
    ]);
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

describe("seller and courier pay", () => {
  const seller = { pay_type: "hourly" as const, pay_rate: 50 };
  it("old saved values parse with the new fields empty", () => {
    expect(parsePayDefaults({ driver: null, order_pay: 5 })).toEqual({ ...EMPTY_PAY_DEFAULTS, order_pay: 5 });
  });
  it("reads the new fields and drops invalid values", () => {
    const p = parsePayDefaults({
      seller,
      courier: "200",
      seller_own: { a: { pay_type: "per_shift", pay_rate: "300" }, b: { pay_type: "x", pay_rate: 5 }, c: null, e: { pay_type: "hourly", pay_rate: -1 } },
      courier_own: { a: 0, b: -3, c: "x", e: null },
    });
    expect(p.seller).toEqual(seller);
    expect(p.courier).toBe(200);
    expect(p.seller_own).toEqual({ a: { pay_type: "per_shift", pay_rate: 300 } });
    expect(p.courier_own).toEqual({ a: 0 });
    expect(parsePayDefaults({ seller_own: [1], courier_own: "x" })).toEqual(EMPTY_PAY_DEFAULTS);
  });
  it("saving and reading again changes nothing", () => {
    const p = parsePayDefaults({ seller, courier: 150, seller_own: { a: seller }, courier_own: { b: 9 } });
    expect(parsePayDefaults(JSON.stringify(p))).toEqual(p);
  });
  it("an older screen's body over the saved value keeps them", () => {
    const saved = parsePayDefaults({ seller, courier: 150, seller_own: { a: seller } });
    const body = { driver: null, folder: null, ops_manager: 90, customer_manager: null, marketing: null, order_pay: null };
    expect(parsePayDefaults({ ...saved, ...body })).toEqual({ ...saved, ops_manager: 90 });
  });
  it("own pay wins, 0 counts as set, else the job's, else null", () => {
    const p = parsePayDefaults({ seller, courier: 150, seller_own: { a: { pay_type: "hourly", pay_rate: 0 } }, courier_own: { a: 0 } });
    expect(sellerPayFor(p, "a")).toEqual({ type: "hourly", rate: 0 });
    expect(sellerPayFor(p, "b")).toEqual({ type: "hourly", rate: 50 });
    expect(courierPayFor(p, "a")).toBe(0);
    expect(courierPayFor(p, "b")).toBe(150);
    expect(sellerPayFor(EMPTY_PAY_DEFAULTS, "a")).toBeNull();
    expect(courierPayFor(d, "a")).toBeNull();
  });
  it("is not copied to employees", () => {
    const people = [{ id: "a", role: "worker", work_types: ["stall_seller", "courier"], pay: { pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: null } }];
    expect(followersToUpdate(people, EMPTY_PAY_DEFAULTS, parsePayDefaults({ seller, courier: 150 }))).toEqual([]);
  });
});

describe("where the pay is saved", () => {
  const seller = { pay_type: "hourly" as const, pay_rate: 50 };
  const full = parsePayDefaults({ driver: { pay_type: "per_shift", pay_rate: 350 }, ops_manager: 200, seller, courier: 150, seller_own: { a: seller } });
  const rows = (writes: { key: string; value: unknown }[]) => Object.fromEntries(writes.map((w) => [w.key, w.value]));

  it("the live site's older save can't erase seller and courier pay", () => {
    const saved = rows(payDefaultsWrites(EMPTY_PAY_DEFAULTS, full, false));
    // The old version writes the whole row with only the fields it knows.
    saved[PAY_DEFAULTS_KEY] = { driver: null, folder: null, ops_manager: 90, customer_manager: null, marketing: null, order_pay: null };
    expect(joinPayDefaults(saved[PAY_DEFAULTS_KEY], saved[WEEK_PAY_KEY])).toMatchObject({ ops_manager: 90, seller, courier: 150, seller_own: { a: seller } });
  });
  it("writes only the row that changed, and nothing for the same pay", () => {
    const keys = (after: PayDefaults, has = true) => payDefaultsWrites(full, after, has).map((w) => w.key);
    expect(keys(full)).toEqual([]);
    expect(keys({ ...full, courier: 160 })).toEqual([WEEK_PAY_KEY]);
    expect(keys({ ...full, ops_manager: 1 })).toEqual([PAY_DEFAULTS_KEY]);
    // Still only inside the first row: moved out before that row is written without them.
    expect(keys({ ...full, ops_manager: 1 }, false)).toEqual([WEEK_PAY_KEY, PAY_DEFAULTS_KEY]);
  });
  it("reads the fields from the first row until the second exists, and an emptied second row counts", () => {
    expect(joinPayDefaults(full, undefined)).toEqual(full);
    expect(joinPayDefaults(full, { seller: null, courier: null }).seller ?? null).toBeNull();
  });
  it("a failed read throws and is never 'nothing set'", async () => {
    const db = (answer: unknown) => ({ from: () => ({ select: () => ({ in: async () => answer }) }) }) as unknown as Parameters<typeof loadPayDefaults>[0];
    await expect(loadPayDefaults(db({ data: null, error: { message: "down" } }))).rejects.toThrow("down");
    expect(await loadPayDefaults(db({ data: [], error: null }))).toEqual({ defaults: EMPTY_PAY_DEFAULTS, hasWeekRow: false });
  });
  it("the pay rows are in no public list", () => {
    for (const key of [WEEK_PAY_KEY, PAY_DEFAULTS_KEY]) expect([...PUBLIC_SETTING_KEYS] as string[]).not.toContain(key);
    const dir = "supabase/migrations";
    const sql = readdirSync(dir).filter((f) => f.startsWith("063")).map((f) => readFileSync(`${dir}/${f}`, "utf8")).join();
    expect(sql).toContain("system_settings");
    for (const key of [WEEK_PAY_KEY, "week_plan_parts", "week_plan_turn"]) expect(sql).not.toContain(key);
  });
});
