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

const STALL_TAB: StaffTab = { key: "stall", label: "דוכן", href: "/staff/stall", match: ["/staff/stall"] };

const WORK_TABS: { type: string; tab: StaffTab }[] = [
  { type: "stall_seller", tab: STALL_TAB },
  { type: "supply_runner", tab: { key: "supply", label: "נהג", href: "/staff/supply", match: ["/staff/supply"] } },
  // The folder works on the driver's page (its last step); a driver who folds has one tab.
  { type: "folder", tab: { key: "supply", label: "פירוק דוכנים", href: "/staff/supply", match: ["/staff/supply"] } },
  { type: "courier", tab: { key: "deliveries", label: "משלוחים", href: "/staff/deliveries", match: ["/staff/deliveries"] } },
];

/** Everyone but the owners: the next shift, asking to work, pay and their own link. A worker's first tab. */
const ME_TAB: StaffTab = { key: "me", label: "אזור אישי", href: "/staff/me", match: ["/staff/me"] };

const ORDERS_TAB: StaffTab = { key: "orders", label: "הזמנות", href: "/staff/orders", match: ["/staff/orders"] };

/**
 * The tabs of the main role first, then one tab per extra job, at most 4,
 * and "אזור אישי". One tab means a single screen: the shell then shows no tab bar.
 * `atStall`: scheduled at a stall this week. An owner or ops manager then gets
 * "דוכן" first, on top of their own tabs, and only then (owner, 2026-12-25).
 */
export function tabsFor(who: StaffIdentity, atStall = false): StaffTab[] {
  const manager = hasRole(who, "owner") || hasRole(who, "ops_manager");
  if (!manager) return roleTabs(who);
  const own = roleTabs({ ...who, work_types: who.work_types.filter((w) => w !== "stall_seller") });
  return atStall ? [STALL_TAB, ...own] : own;
}

function roleTabs(who: StaffIdentity): StaffTab[] {
  const tabs: StaffTab[] = [];
  const owner = hasRole(who, "owner");
  const ops = hasRole(who, "ops_manager");
  if (owner) {
    // Pay is a tab inside "כסף", stall management one inside "דוכנים" (owner, 2026-12-10).
    return [
      { key: "now", label: "השבוע", href: "/staff", match: ["/staff", "/staff/summary", "/staff/stalls"] },
      { key: "money", label: "כסף", href: "/staff/money", match: ["/staff/money", "/staff/expenses", "/staff/payroll"] },
      // "זרים": statistics and management (owner, 2026-12-20).
      { key: "bouquets", label: "זרים", href: "/staff/summary/bouquets", match: ["/staff/summary/bouquets", "/staff/products"] },
      { key: "team", label: "צוות", href: "/staff/team", match: ["/staff/team"] },
      { key: "more", label: "עוד", href: "/staff/more", match: ["/staff/more"], rest: true },
    ];
  }
  if (ops) {
    // Friday, and a checklist of what to get ready before it (owner, 2026-12-29). The plan, the supplier and the team are the owner's.
    tabs.push({ key: "field", label: "יום שישי", href: "/staff/stalls", match: ["/staff/stalls", "/staff/inventory"] });
    tabs.push({ key: "week", label: "מהלך השבוע", href: "/staff/week", match: ["/staff/week"] });
  }
  // The order manager: one screen of their own, or an extra tab next to the ops manager's.
  if (!owner && hasRole(who, "customer_manager")) tabs.push(ORDERS_TAB);
  for (const { type, tab } of WORK_TABS) {
    if (who.work_types.includes(type) && !tabs.some((t) => t.key === tab.key)) tabs.push(tab);
  }
  const jobs = tabs.slice(0, ops ? MAX_TABS + 1 : MAX_TABS);
  return ops || hasRole(who, "customer_manager") ? [...jobs, ME_TAB] : [ME_TAB, ...jobs];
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
  if (pathname === "/staff/me" || pathname === "/staff/guide") return null;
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
export type WeekCrew = {
  drivers: string[];
  couriers: string[];
  sellers: string[];
  /** Who takes the sellers and equipment back at the end of Friday (the driver when nobody else is set). */
  folders?: string[];
};

/** A seller (and nothing more) gets a help button with the numbers instead of a call button (owner, 2026-12-19). */
export function isSellerOnly(who: StaffIdentity): boolean {
  return who.work_types.includes("stall_seller") && !hasRole(who, "owner") && !hasRole(who, "ops_manager") && !hasRole(who, "customer_manager");
}

/**
 * Who "צריך עזרה?" lists (owner, 2026-12-20): the owners and the ops managers
 * first, for everyone (the owner sees the ops managers).
 * On top, the people this week's Friday needs (2026-12-09): the ops manager
 * gets the driver, the courier and the sellers; a seller gets the driver; the
 * driver gets the sellers. Each of those shows with their job.
 */
export function callTargetsFor(
  me: StaffIdentity & { id: string },
  people: CallCandidate[],
  crew: WeekCrew = { drivers: [], couriers: [], sellers: [] },
): CallTarget[] {
  const usable = people.filter((p) => p.is_active && p.id !== me.id && p.phone);
  const byId = new Map(usable.map((p) => [p.id, p]));
  const isOwnerMe = hasRole(me, "owner");
  const ops = hasRole(me, "ops_manager");
  const has = (p: CallCandidate, r: string) => p.role === r || (p.roles ?? []).includes(r);
  const byName = (a: CallCandidate, b: CallCandidate) => a.full_name.localeCompare(b.full_name, "he");
  // Name and job, the same for everyone in the list (owner, 2026-12-09).
  const owners = isOwnerMe ? [] : usable.filter((p) => has(p, "owner")).sort(byName);
  const opsManagers = usable.filter((p) => has(p, "ops_manager") && !has(p, "owner")).sort(byName);
  const out: CallTarget[] = [
    ...owners.map((p) => ({ id: p.id, name: `${p.full_name} · בעלים`, phone: p.phone as string })),
    ...opsManagers.map((p) => ({ id: p.id, name: `${p.full_name} · מנהל תפעול`, phone: p.phone as string })),
  ];
  if (isOwnerMe) return out;

  const folders = crew.folders ?? crew.drivers;
  const jobOf = (id: string, fallback: string) =>
    crew.drivers.includes(id) && folders.includes(id) ? "נהג ומקפל" : folders.includes(id) ? "מקפל" : crew.drivers.includes(id) ? "נהג" : fallback;
  const extra: [string[], string][] = [];
  if (ops) extra.push([crew.drivers, "נהג"], [folders, "מקפל"], [crew.couriers, "שליח"], [crew.sellers, "מוכר"]);
  else {
    if (me.work_types.includes("supply_runner") || me.work_types.includes("folder")) extra.push([crew.sellers, "מוכר"]);
  }
  const add = (list: CallTarget[], ids: string[], job: string) => {
    for (const id of ids) {
      const p = byId.get(id);
      if (!p || list.some((t) => t.id === id) || out.some((t) => t.id === id)) continue;
      list.push({ id, name: `${p.full_name} · ${jobOf(id, job)}`, phone: p.phone as string });
    }
  };
  // A seller: after the managers, the folder (asking to be picked up), then the driver.
  const rest: CallTarget[] = [];
  if (!ops && me.work_types.includes("stall_seller")) {
    add(rest, folders, "מקפל");
    add(rest, crew.drivers, "נהג");
  }
  for (const [ids, job] of extra) add(rest, ids, job);
  return [...out, ...rest];
}

/** A tel: link for an Israeli number as stored (digits, maybe +972). */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
