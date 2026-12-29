import { describe, expect, it } from "vitest";
import { activeTab, callTargetsFor, isTabRoot, tabsFor, telHref, type CallCandidate } from "./shell";
import type { StaffIdentity } from "./access";

const labels = (who: StaffIdentity) => tabsFor(who).map((t) => t.label);

describe("tabsFor", () => {
  it("owner and partner: now / money (with pay) / bouquets / team / more", () => {
    expect(labels({ role: "owner", roles: ["owner"], work_types: [] })).toEqual(["השבוע", "כסף", "זרים", "צוות", "עוד"]);
  });

  it("ops manager: Friday and their own page", () => {
    expect(labels({ role: "ops_manager", roles: ["ops_manager"], work_types: [] })).toEqual(["יום שישי", "מהלך השבוע", "אזור אישי"]);
  });

  it("a worker gets their own page and their job; whoever approves orders starts with the orders", () => {
    expect(labels({ role: "worker", work_types: ["stall_seller"] })).toEqual(["אזור אישי", "דוכן"]);
    expect(labels({ role: "worker", work_types: [] })).toEqual(["אזור אישי"]);
    expect(labels({ role: "worker", work_types: ["supply_runner"] })).toEqual(["אזור אישי", "נהג"]);
    expect(labels({ role: "worker", work_types: ["courier"] })).toEqual(["אזור אישי", "משלוחים"]);
    expect(labels({ role: "customer_manager", roles: ["customer_manager"], work_types: [] })).toEqual(["הזמנות", "אזור אישי"]);
  });

  it("extra jobs add a tab each, at most 4 and their own page", () => {
    expect(tabsFor({ role: "ops_manager", roles: ["ops_manager", "customer_manager"], work_types: ["stall_seller", "supply_runner", "courier"] })).toHaveLength(6);
    expect(labels({ role: "customer_manager", roles: ["customer_manager"], work_types: ["courier"] })).toEqual(["הזמנות", "משלוחים", "אזור אישי"]);
  });

  it("a manager scheduled at a stall gets it first and loses no tab; otherwise no stall tab", () => {
    const both: StaffIdentity = { role: "ops_manager", roles: ["ops_manager", "customer_manager"], work_types: ["stall_seller"] };
    expect(tabsFor(both, true).map((t) => t.label)).toEqual(["דוכן", "יום שישי", "מהלך השבוע", "הזמנות", "אזור אישי"]);
    expect(labels(both)).toEqual(["יום שישי", "מהלך השבוע", "הזמנות", "אזור אישי"]);
    const owner: StaffIdentity = { role: "owner", roles: ["owner"], work_types: [] };
    expect(tabsFor(owner, true).map((t) => t.label)).toEqual(["דוכן", "השבוע", "כסף", "זרים", "צוות", "עוד"]);
    expect(activeTab(tabsFor(owner, true), "/staff/stall")?.key).toBe("stall");
    expect(activeTab(tabsFor(owner, true), "/staff/stalls")?.key).toBe("now");
  });

  it("a seller's own stall tab does not depend on the schedule", () => {
    expect(labels({ role: "worker", work_types: ["stall_seller", "courier"] })).toEqual(["אזור אישי", "דוכן", "משלוחים"]);
  });
});

describe("activeTab", () => {
  const owner = tabsFor({ role: "owner", roles: ["owner"], work_types: [] });
  const ops = tabsFor({ role: "ops_manager", roles: ["ops_manager"], work_types: [] });

  it("finds the tab of a page and its sub-pages", () => {
    expect(activeTab(owner, "/staff")?.key).toBe("now");
    expect(activeTab(owner, "/staff/money/week/2026-12-06")?.key).toBe("money");
    expect(activeTab(owner, "/staff/summary/bouquets")?.key).toBe("bouquets");
    expect(activeTab(owner, "/staff/products/new")?.key).toBe("bouquets");
    expect(activeTab(ops, "/staff/stalls")?.key).toBe("field");
  });

  it("the owner's other pages belong to 'more'; my area to none, and to 'שלי' for the others", () => {
    expect(activeTab(owner, "/staff/customers")?.key).toBe("more");
    expect(activeTab(owner, "/staff/me")).toBeNull();
    expect(activeTab(ops, "/staff/me")?.key).toBe("me");
    expect(activeTab(ops, "/staff/orders")).toBeNull();
  });

  it("tab roots have no back arrow", () => {
    expect(isTabRoot(owner, "/staff/money", "/staff")).toBe(true);
    expect(isTabRoot(owner, "/staff/money/week/x", "/staff")).toBe(false);
  });
});

describe("callTargetsFor", () => {
  const people: CallCandidate[] = [
    { id: "o1", full_name: "בעלים", phone: "0501111111", role: "owner", roles: ["owner"], is_active: true },
    { id: "o2", full_name: "שותף", phone: "0502222222", role: "owner", roles: ["owner"], is_active: true },
    { id: "m1", full_name: "אלון", phone: "0503333333", role: "ops_manager", roles: ["ops_manager"], is_active: true },
    { id: "m2", full_name: "ישן", phone: "0504444444", role: "ops_manager", roles: ["ops_manager"], is_active: false },
    { id: "c1", full_name: "דנה", phone: "0505555555", role: "customer_manager", roles: ["customer_manager"], is_active: true },
  ];
  const names = (me: StaffIdentity & { id: string }) => callTargetsFor(me, people).map((t) => t.name);

  it("everyone gets the owners, then the active ops managers", () => {
    expect(names({ id: "w", role: "worker", work_types: ["stall_seller"] })).toEqual(["בעלים · בעלים", "שותף · בעלים", "אלון · מנהל תפעול"]);
    expect(names({ id: "m1", role: "ops_manager", roles: ["ops_manager"], work_types: [] })).toEqual(["בעלים · בעלים", "שותף · בעלים"]);
    expect(names({ id: "c1", role: "customer_manager", roles: ["customer_manager"], work_types: ["courier"] })).toEqual([
      "בעלים · בעלים",
      "שותף · בעלים",
      "אלון · מנהל תפעול",
    ]);
  });

  it("the owner gets the ops managers, and nobody rings themself", () => {
    expect(names({ id: "o1", role: "owner", roles: ["owner"], work_types: [] })).toEqual(["אלון · מנהל תפעול"]);
    expect(callTargetsFor({ id: "m1", role: "worker", roles: ["ops_manager"], work_types: [] }, people).map((t) => t.id)).not.toContain(
      "m1",
    );
  });

  it("this Friday's crew: ops sees driver, courier, sellers; seller sees driver; driver sees sellers", () => {
    const crewPeople: CallCandidate[] = [
      ...people,
      { id: "d1", full_name: "נהג", phone: "0506666666", role: "worker", is_active: true },
      { id: "s1", full_name: "מוכרת", phone: "0507777777", role: "worker", is_active: true },
      { id: "k1", full_name: "שליח", phone: "0508888888", role: "worker", is_active: true },
    ];
    const crew = { drivers: ["d1"], couriers: ["k1"], sellers: ["s1", "m1"] };
    const n = (me: StaffIdentity & { id: string }) => callTargetsFor(me, crewPeople, crew).map((t) => t.name);
    expect(n({ id: "m1", role: "ops_manager", roles: ["ops_manager"], work_types: [] })).toEqual([
      "בעלים · בעלים",
      "שותף · בעלים",
      "נהג · נהג ומקפל",
      "שליח · שליח",
      "מוכרת · מוכר",
    ]);
    const M = ["בעלים · בעלים", "שותף · בעלים", "אלון · מנהל תפעול"];
    // A seller: the managers, then the folder (with no folder set, the driver folds).
    expect(n({ id: "s1", role: "worker", work_types: ["stall_seller"] })).toEqual([...M, "נהג · נהג ומקפל"]);
    // Someone else folds: managers, folder, driver; the folder sees the sellers.
    const withFolder = { ...crew, folders: ["k1"] };
    expect(callTargetsFor({ id: "s1", role: "worker", work_types: ["stall_seller"] }, crewPeople, withFolder).map((t) => t.name)).toEqual([
      ...M,
      "שליח · מקפל",
      "נהג · נהג",
    ]);
    expect(callTargetsFor({ id: "k1", role: "worker", work_types: ["folder"] }, crewPeople, withFolder).map((t) => t.name)).toEqual([
      ...M,
      "מוכרת · מוכר",
    ]);
    // The ops manager already listed is not added again as a seller.
    expect(n({ id: "d1", role: "worker", work_types: ["supply_runner"] })).toEqual([...M, "מוכרת · מוכר"]);
    expect(n({ id: "k1", role: "worker", work_types: ["courier"] })).toEqual(M);
  });

  it("tel links keep digits only", () => {
    expect(telHref("050-123 4567")).toBe("tel:0501234567");
  });
});
