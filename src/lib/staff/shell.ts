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
    // Team and pay are a tab each (owner, 2026-12-09): the owner's five, nothing added.
    return [
      { key: "now", label: "עכשיו", href: "/staff", match: ["/staff", "/staff/summary"] },
      { key: "money", label: "כסף", href: "/staff/money", match: ["/staff/money", "/staff/expenses"] },
      { key: "team", label: "צוות", href: "/staff/team", match: ["/staff/team"] },
      { key: "payroll", label: "שכר", href: "/staff/payroll", match: ["/staff/payroll"] },
      { key: "more", label: "עוד", href: "/staff/more", match: ["/staff/more"], rest: true },
    ];
  }
  if (ops) {
    tabs.push(
      {
        key: "week",
        label: "השבוע",
        href: "/staff/tasks",
        match: ["/staff/tasks", "/staff/schedule", "/staff/inventory"],
      },
      { key: "field", label: "שישי בשטח", href: "/staff/stalls", match: ["/staff/stalls"] },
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

/** Who works this week's Friday, by job (employee ids). */
export type WeekCrew = { drivers: string[]; couriers: string[]; sellers: string[] };

/**
 * Who the call button rings (owner's decisions, 2026-12-08/09): seller, driver
 * and courier ring every ops manager; the ops manager and the order manager
 * ring the owners (owner and partner alike). The owner rings no one.
 * On top, the people this week's Friday needs (2026-12-09): the ops manager
 * gets the driver, the courier and the sellers; a seller gets the driver; the
 * driver gets the sellers. Each of those shows with their job.
 */
export function callTargetsFor(
  me: StaffIdentity & { id: string },
  people: CallCandidate[],
  crew: WeekCrew = { drivers: [], couriers: [], sellers: [] },
): CallTarget[] {
  if (hasRole(me, "owner")) return [];
  const usable = people.filter((p) => p.is_active && p.id !== me.id && p.phone);
  const byId = new Map(usable.map((p) => [p.id, p]));
  const ops = hasRole(me, "ops_manager");
  const manager = ops || hasRole(me, "customer_manager");
  const want = manager ? "owner" : "ops_manager";
  const out: CallTarget[] = usable
    .filter((p) => p.role === want || (p.roles ?? []).includes(want))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "he"))
    // Name and job, the same for everyone in the list (owner, 2026-12-09).
    .map((p) => ({ id: p.id, name: `${p.full_name} · ${manager ? "בעלים" : "מנהל תפעול"}`, phone: p.phone as string }));

  const extra: [string[], string][] = [];
  if (ops) extra.push([crew.drivers, "נהג"], [crew.couriers, "שליח"], [crew.sellers, "מוכר"]);
  else {
    if (me.work_types.includes("stall_seller")) extra.push([crew.drivers, "נהג"]);
    if (me.work_types.includes("supply_runner")) extra.push([crew.sellers, "מוכר"]);
  }
  for (const [ids, job] of extra) {
    for (const id of ids) {
      const p = byId.get(id);
      if (!p || out.some((t) => t.id === id)) continue;
      out.push({ id, name: `${p.full_name} · ${job}`, phone: p.phone as string });
    }
  }
  return out;
}

/** A tel: link for an Israeli number as stored (digits, maybe +972). */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
