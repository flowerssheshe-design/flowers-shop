// The staff app frame: the tabs at the bottom (per role) and who the call
// button at the top rings. Pure, shared by the server layout and the client
// shell (docs/screens-plan.html, "לכל העובדים").

import { hasRole, type StaffIdentity } from "@/lib/staff/access";

export type StaffTab = {
  key: string;
  label: string;
  href: string;
  /** Pages that belong to this tab (path prefixes; "/staff" only matches itself). */
  match: string[];
  /** The tab that lights up for any page no other tab claims (the owner's "עוד"). */
  rest?: boolean;
};

const MAX_TABS = 4;

const WORK_TABS: { type: string; tab: StaffTab }[] = [
  { type: "stall_seller", tab: { key: "stall", label: "דוכן", href: "/staff/stall", match: ["/staff/stall"] } },
  { type: "supply_runner", tab: { key: "supply", label: "נהג", href: "/staff/supply", match: ["/staff/supply"] } },
  { type: "courier", tab: { key: "deliveries", label: "משלוחים", href: "/staff/deliveries", match: ["/staff/deliveries"] } },
];

const ORDERS_TAB: StaffTab = { key: "orders", label: "הזמנות", href: "/staff/orders", match: ["/staff/orders"] };

/**
 * The tabs of the main role first, then one tab per extra job, at most 4.
 * One tab means a single screen: the shell then shows no tab bar.
 */
export function tabsFor(who: StaffIdentity): StaffTab[] {
  const tabs: StaffTab[] = [];
  const owner = hasRole(who, "owner");
  const ops = hasRole(who, "ops_manager");
  if (owner) {
    tabs.push(
      { key: "now", label: "עכשיו", href: "/staff", match: ["/staff", "/staff/summary"] },
      { key: "money", label: "כסף", href: "/staff/money", match: ["/staff/money", "/staff/expenses", "/staff/payroll"] },
      { key: "more", label: "עוד", href: "/staff/more", match: ["/staff/more"], rest: true },
    );
  } else if (ops) {
    tabs.push(
      {
        key: "week",
        label: "השבוע",
        href: "/staff/tasks",
        match: ["/staff/tasks", "/staff/schedule", "/staff/inventory"],
      },
      { key: "field", label: "שישי בשטח", href: "/staff/stalls", match: ["/staff/stalls", "/staff/closing"] },
      { key: "team", label: "צוות", href: "/staff/team", match: ["/staff/team"] },
    );
  }
  // The order manager: one screen of their own, or an extra tab next to the ops manager's.
  if (!owner && hasRole(who, "customer_manager")) tabs.push(ORDERS_TAB);
  for (const { type, tab } of WORK_TABS) {
    if (who.work_types.includes(type)) tabs.push(tab);
  }
  return tabs.slice(0, MAX_TABS);
}

function matches(pathname: string, prefix: string): boolean {
  if (prefix === "/staff") return pathname === "/staff";
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/** The tab that holds this page (longest matching prefix), or the "rest" tab, or none. */
export function activeTab(tabs: StaffTab[], pathname: string): StaffTab | null {
  let best: { tab: StaffTab; len: number } | null = null;
  for (const tab of tabs) {
    for (const m of tab.match) {
      if (matches(pathname, m) && (!best || m.length > best.len)) best = { tab, len: m.length };
    }
  }
  if (best) return best.tab;
  if (pathname === "/staff/me") return null;
  return tabs.find((t) => t.rest) ?? null;
}

/** Is this the first screen of a tab (no back arrow needed)? */
export function isTabRoot(tabs: StaffTab[], pathname: string, home: string): boolean {
  return pathname === home || tabs.some((t) => t.href === pathname);
}

export type CallTarget = { id: string; name: string; phone: string };

export type CallCandidate = {
  id: string;
  full_name: string;
  phone: string | null;
  role: string;
  roles?: string[] | null;
  is_active: boolean;
};

/**
 * Who the call button rings (owner's decisions, 2026-12-08): seller, driver
 * and courier ring every ops manager; the ops manager and the order manager
 * ring the owners (owner and partner alike). The owner rings no one.
 */
export function callTargetsFor(me: StaffIdentity & { id: string }, people: CallCandidate[]): CallTarget[] {
  if (hasRole(me, "owner")) return [];
  const manager = hasRole(me, "ops_manager") || hasRole(me, "customer_manager");
  const want = manager ? "owner" : "ops_manager";
  return people
    .filter((p) => p.is_active && p.id !== me.id && p.phone)
    .filter((p) => p.role === want || (p.roles ?? []).includes(want))
    .map((p) => ({ id: p.id, name: p.full_name, phone: p.phone as string }))
    .sort((a, b) => a.name.localeCompare(b.name, "he"));
}

/** A tel: link for an Israeli number as stored (digits, maybe +972). */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
