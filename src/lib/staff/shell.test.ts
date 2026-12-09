import { describe, expect, it } from "vitest";
import { activeTab, callTargetsFor, isTabRoot, tabsFor, telHref, type CallCandidate } from "./shell";
import type { StaffIdentity } from "./access";

const labels = (who: StaffIdentity) => tabsFor(who).map((t) => t.label);

describe("tabsFor", () => {
  it("owner and partner: now / money / team / pay / more", () => {
    expect(labels({ role: "owner", roles: ["owner"], work_types: [] })).toEqual(["עכשיו", "כסף", "צוות", "שכר", "עוד"]);
  });

  it("ops manager: week / Friday in the field / team", () => {
    expect(labels({ role: "ops_manager", roles: ["ops_manager"], work_types: [] })).toEqual(["השבוע", "שישי בשטח", "צוות"]);
  });

  it("single-screen roles get one tab (no bar)", () => {
    expect(labels({ role: "worker", work_types: ["stall_seller"] })).toEqual(["דוכן"]);
    expect(labels({ role: "worker", work_types: ["supply_runner"] })).toEqual(["נהג"]);
    expect(labels({ role: "worker", work_types: ["courier"] })).toEqual(["משלוחים"]);
    expect(labels({ role: "customer_manager", roles: ["customer_manager"], work_types: [] })).toEqual(["הזמנות"]);
  });

  it("extra jobs add a tab each, at most 4", () => {
    expect(labels({ role: "ops_manager", roles: ["ops_manager"], work_types: ["stall_seller"] })).toEqual([
      "השבוע",
      "שישי בשטח",
      "צוות",
      "דוכן",
    ]);
    expect(tabsFor({ role: "ops_manager", roles: ["ops_manager", "customer_manager"], work_types: ["courier"] })).toHaveLength(4);
    expect(labels({ role: "customer_manager", roles: ["customer_manager"], work_types: ["courier"] })).toEqual(["הזמנות", "משלוחים"]);
  });
});

describe("activeTab", () => {
  const owner = tabsFor({ role: "owner", roles: ["owner"], work_types: [] });
  const ops = tabsFor({ role: "ops_manager", roles: ["ops_manager"], work_types: [] });

  it("finds the tab of a page and its sub-pages", () => {
    expect(activeTab(owner, "/staff")?.key).toBe("now");
    expect(activeTab(owner, "/staff/money/week/2026-12-06")?.key).toBe("money");
    expect(activeTab(ops, "/staff/stalls")?.key).toBe("field");
  });

  it("the owner's other pages belong to 'more'; my area to none", () => {
    expect(activeTab(owner, "/staff/products/new")?.key).toBe("more");
    expect(activeTab(owner, "/staff/me")).toBeNull();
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

  it("seller, driver and courier ring the active ops managers", () => {
    expect(names({ id: "w", role: "worker", work_types: ["stall_seller"] })).toEqual(["אלון · מנהל תפעול"]);
  });

  it("ops and order manager ring the owner and the partner", () => {
    expect(names({ id: "m1", role: "ops_manager", roles: ["ops_manager"], work_types: [] })).toEqual(["בעלים · בעלים", "שותף · בעלים"]);
    expect(names({ id: "c1", role: "customer_manager", roles: ["customer_manager"], work_types: ["courier"] })).toEqual([
      "בעלים · בעלים",
      "שותף · בעלים",
    ]);
  });

  it("the owner rings no one, and nobody rings themself", () => {
    expect(names({ id: "o1", role: "owner", roles: ["owner"], work_types: [] })).toEqual([]);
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
      "נהג · נהג",
      "שליח · שליח",
      "מוכרת · מוכר",
    ]);
    expect(n({ id: "s1", role: "worker", work_types: ["stall_seller"] })).toEqual(["אלון · מנהל תפעול", "נהג · נהג"]);
    // The ops manager already listed is not added again as a seller.
    expect(n({ id: "d1", role: "worker", work_types: ["supply_runner"] })).toEqual(["אלון · מנהל תפעול", "מוכרת · מוכר"]);
    expect(n({ id: "k1", role: "worker", work_types: ["courier"] })).toEqual(["אלון · מנהל תפעול"]);
  });

  it("tel links keep digits only", () => {
    expect(telHref("050-123 4567")).toBe("tel:0501234567");
  });
});
