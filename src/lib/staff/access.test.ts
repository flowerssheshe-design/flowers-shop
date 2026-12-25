import { describe, expect, it } from "vitest";
import { GROUP_ORDER, SECTIONS, allowedSections, homeHref, menuSections, type StaffIdentity } from "./access";

const topicsOf = (who: StaffIdentity) => {
  const groups = new Set(menuSections(who).map((s) => s.group));
  return GROUP_ORDER.filter((g) => groups.has(g));
};

describe("staff menu topics", () => {
  it("every section belongs to a known topic", () => {
    for (const s of SECTIONS) expect(GROUP_ORDER).toContain(s.group);
  });

  it("owners see every topic but bouquets and stalls (not under עוד) and land on this week", () => {
    const owner: StaffIdentity = { role: "owner", work_types: [] };
    expect(topicsOf(owner)).toEqual(GROUP_ORDER.filter((g) => g !== "products" && g !== "stall"));
    expect(homeHref(owner)).toBe("/staff");
  });

  it("the shift manager gets tasks, stalls, orders, team and stock, and lands on tasks", () => {
    const ops: StaffIdentity = { role: "ops_manager", work_types: [] };
    expect(topicsOf(ops)).toEqual(["overview", "stall", "orders", "team", "products"]);
    expect(homeHref(ops)).toBe("/staff/tasks");
  });

  it("a stall seller sees only selling and their own area, and lands on the stall", () => {
    const seller: StaffIdentity = { role: "worker", work_types: ["stall_seller"] };
    expect(allowedSections(seller).map((s) => s.key)).toEqual(["stall", "me", "guide"]);
    expect(homeHref(seller)).toBe("/staff/stall");
  });

  it("a courier lands on deliveries; the customer manager on the website orders", () => {
    expect(homeHref({ role: "worker", work_types: ["courier"] })).toBe("/staff/deliveries");
    expect(homeHref({ role: "customer_manager", work_types: [] })).toBe("/staff/orders");
    expect(topicsOf({ role: "customer_manager", work_types: [] })).toEqual(["orders"]);
  });

  it("the old marketing role counts as the customer manager until migration 057", () => {
    const old: StaffIdentity = { role: "marketing", roles: ["marketing"], work_types: [] };
    expect(homeHref(old)).toBe("/staff/orders");
    expect(allowedSections(old).map((s) => s.key)).toContain("orders");
  });

  it("the customer manager sees no money, pay, supplier, stock or stalls", () => {
    const cm: StaffIdentity = { role: "customer_manager", roles: ["customer_manager"], work_types: [] };
    const keys = allowedSections(cm).map((s) => s.key);
    // Marketing is the owners' only (owner's decision 2026-12-08).
    for (const k of ["money", "payroll", "supplier", "inventory", "stalls", "closing", "customers", "settings", "marketing", "marketing_whatsapp"]) expect(keys).not.toContain(k);
  });
});

describe("responsibilities and work types are separate", () => {
  it("an ops manager who is also the customer manager gets both areas", () => {
    const both: StaffIdentity = { role: "ops_manager", roles: ["ops_manager", "customer_manager"], work_types: [] };
    const keys = allowedSections(both).map((s) => s.key);
    expect(keys).toContain("schedule");
    expect(keys).toContain("orders");
    expect(keys).not.toContain("money");
  });

  it("a customer manager who also sells at the stall gets the stall, orders and my area", () => {
    const m: StaffIdentity = { role: "customer_manager", roles: ["customer_manager"], work_types: ["stall_seller"] };
    const keys = allowedSections(m).map((s) => s.key);
    expect(keys).toEqual(expect.arrayContaining(["stall", "me", "orders"]));
  });

  it("Friday's closing (donated, gaps, transfers) is the ops manager's; no stalls lead (removed 2026-12-09)", () => {
    const seller: StaffIdentity = { role: "worker", work_types: ["stall_seller"] };
    expect(allowedSections(seller).map((s) => s.key)).not.toContain("closing");
    expect(allowedSections({ role: "ops_manager", work_types: [] }).map((s) => s.key)).toContain("closing");
    expect(allowedSections({ role: "owner", work_types: [] }).map((s) => s.key)).toContain("closing");
    // It lives inside "שישי בשטח", not as a menu item.
    expect(menuSections({ role: "ops_manager", work_types: [] }).map((s) => s.key)).not.toContain("closing");
  });
});

describe("menu vs. access", () => {
  it("'my area' is open to everyone but not listed in the menu", () => {
    const seller: StaffIdentity = { role: "worker", work_types: ["stall_seller"] };
    expect(allowedSections(seller).map((s) => s.key)).toContain("me");
    expect(menuSections(seller).map((s) => s.key)).toEqual(["stall"]);
  });

  it("the shift manager staffs Friday from stalls; the weekly grid is in no menu", () => {
    const ops: StaffIdentity = { role: "ops_manager", work_types: [] };
    expect(allowedSections(ops).map((s) => s.key)).toContain("schedule"); // API access stays
    expect(menuSections(ops).map((s) => s.key)).not.toContain("schedule");
    // Off the owner's "עוד" too (owner, 2026-12-20), with orders, the supplier order and bouquets.
    for (const k of ["schedule", "orders", "supplier", "products"]) expect(menuSections({ role: "owner", work_types: [] }).map((s) => s.key)).not.toContain(k);
    // Stall management is a tab of "דוכנים", pay a tab of "כסף", stock left to the ops manager (owner, 2026-12-10).
    for (const k of ["stalls", "payroll", "inventory"]) expect(menuSections({ role: "owner", work_types: [] }).map((s) => s.key)).not.toContain(k);
  });
});
