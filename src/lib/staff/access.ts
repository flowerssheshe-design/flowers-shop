// Who can open which part of the staff area. Shared by the nav (client),
// the staff layout and every /api/staff/* route, so keep it free of
// server-only imports.

/**
 * Responsibilities (docs/stock-plan.md, section 3): owner, מנהל תפעול
 * (ops_manager) and אחראי הזמנות (customer_manager). "marketing" is the
 * old name of customer_manager, still read until migration 057 converts it.
 */
export type StaffRole = "owner" | "ops_manager" | "customer_manager" | "marketing" | "worker";
export type WorkType = "stall_seller" | "courier" | "supply_runner" | "folder";

export type StaffIdentity = {
  /** The primary responsibility (owner > ops_manager > customer_manager > worker). */
  role: StaffRole;
  /** Every responsibility the person has. Missing on old sessions: falls back to role. */
  roles?: string[];
  work_types: string[];
};

/** Responsibilities, highest first. "worker" means none. */
export const RESPONSIBILITIES: Exclude<StaffRole, "worker" | "marketing">[] = ["owner", "ops_manager", "customer_manager"];

/** Does this person hold the responsibility (as primary or as an extra one)? */
export function hasRole(w: StaffIdentity, role: Exclude<StaffRole, "worker">): boolean {
  const has = (r: string) => w.role === r || (w.roles ?? []).includes(r);
  // The old "marketing" counts as the customer manager.
  if (role === "customer_manager" || role === "marketing") return has("customer_manager") || has("marketing");
  return has(role);
}

/** The primary role stored in employees.role, derived from all responsibilities. */
export function primaryRole(roles: string[]): StaffRole {
  const r = roles.map((x) => (x === "marketing" ? "customer_manager" : x));
  return RESPONSIBILITIES.find((x) => r.includes(x)) ?? "worker";
}

export type SectionKey =
  | "dashboard"
  | "summary"
  | "tasks"
  | "orders"
  | "schedule"
  | "stalls"
  | "team"
  | "money"
  | "expenses"
  | "payroll"
  | "products"
  | "inventory"
  | "supplier"
  | "customers"
  | "settings"
  | "marketing"
  | "marketing_links"
  | "marketing_whatsapp"
  | "marketing_push"
  | "me"
  | "guide"
  | "more"
  | "stall"
  | "closing"
  | "deliveries"
  | "supply";

/** Menu topics. Each person only sees topics that have a section for them. */
export type SectionGroup =
  | "overview"
  | "stall"
  | "orders"
  | "team"
  | "money"
  | "products"
  | "marketing"
  | "settings";

export type Section = {
  key: SectionKey;
  href: string;
  label: string;
  group: SectionGroup;
  /** lucide-react icon name, resolved in the nav component. */
  icon: string;
  allow: (who: StaffIdentity) => boolean;
  /** Show it in the side menu (default: whenever allowed). */
  inMenu?: (who: StaffIdentity) => boolean;
};

const isOwner = (w: StaffIdentity) => hasRole(w, "owner");
const isOwnerOrOps = (w: StaffIdentity) => isOwner(w) || hasRole(w, "ops_manager");
const isCustomerManager = (w: StaffIdentity) => hasRole(w, "customer_manager");
// Marketing decisions are the owner's; the customer manager carries them out.
// Website orders: payments, preparing, the customers' WhatsApp.
const handlesOrders = (w: StaffIdentity) => isOwnerOrOps(w) || isCustomerManager(w);
// Work types are separate from responsibilities: a customer manager can also sell at a stall.
const hasWork = (type: WorkType) => (w: StaffIdentity) => isOwnerOrOps(w) || w.work_types.includes(type);

export const GROUP_LABELS: Record<SectionGroup, string> = {
  overview: "סקירה",
  stall: "דוכנים ומכירה",
  orders: "הזמנות ומשלוחים",
  team: "צוות ומשמרות",
  money: "כסף",
  products: "זרים ומלאי",
  marketing: "לקוחות ושיווק",
  settings: "הגדרות",
};

/** lucide-react icon name per topic, resolved in the nav component. */
export const GROUP_ICONS: Record<SectionGroup, string> = {
  overview: "LayoutDashboard",
  stall: "Store",
  orders: "ClipboardList",
  team: "Users",
  money: "Wallet",
  products: "Flower2",
  marketing: "TrendingUp",
  settings: "Settings",
};

/** Topic order in the menu. */
export const GROUP_ORDER: SectionGroup[] = [
  "overview",
  "stall",
  "orders",
  "team",
  "money",
  "products",
  "marketing",
  "settings",
];

// Order inside each topic follows this list.
export const SECTIONS: Section[] = [
  { key: "dashboard", href: "/staff", label: "השבוע", group: "overview", icon: "LayoutDashboard", allow: isOwner },
  { key: "summary", href: "/staff/summary", label: "סיכום שבוע", group: "overview", icon: "Newspaper", allow: isOwner },
  { key: "tasks", href: "/staff/tasks", label: "משימות", group: "overview", icon: "ListChecks", allow: isOwner, inMenu: () => false },

  { key: "stall", href: "/staff/stall", label: "מכירה בדוכן", group: "stall", icon: "ShoppingBasket", allow: hasWork("stall_seller"), inMenu: (w) => !isOwner(w) },
  // Friday's closing API (donated, gaps, transfers): the ops manager does it inside "שישי בשטח".
  // No page of its own since the stalls lead role was removed (owner's decision 2026-12-09).
  { key: "closing", href: "/staff/stalls", label: "סגירת שישי", group: "stall", icon: "ClipboardCheck", allow: isOwnerOrOps, inMenu: () => false },
  // Inside "דוכנים" as the "ניהול" tab (owner, 2026-12-10), not a menu item.
  { key: "stalls", href: "/staff/stalls", label: "ניהול דוכנים ושיבוץ", group: "stall", icon: "Store", allow: isOwnerOrOps, inMenu: (w) => !isOwner(w) },

  // Off the owner's "עוד" (owner, 2026-12-20): orders, supplier order and the week board open from the home screen; bouquets is a tab.
  { key: "orders", href: "/staff/orders", label: "הזמנות לקוחות", group: "orders", icon: "ClipboardList", allow: handlesOrders, inMenu: (w) => !isOwner(w) },
  { key: "deliveries", href: "/staff/deliveries", label: "משלוחים", group: "orders", icon: "Bike", allow: hasWork("courier") },
  { key: "supply", href: "/staff/supply", label: "איסוף מהספק", group: "orders", icon: "PackageOpen", allow: (w) => hasWork("supply_runner")(w) || w.work_types.includes("folder") },
  // The owners' only (owner's decision 2026-12-08): the ops manager works with what was locked.
  { key: "supplier", href: "/staff/supplier", label: "הזמנה מהספק", group: "orders", icon: "Truck", allow: isOwner, inMenu: () => false },

  // Opened from the name at the bottom of the menu, not listed in it.
  { key: "me", href: "/staff/me", label: "האזור האישי", group: "team", icon: "UserRound", allow: () => true, inMenu: () => false },
  // The "?" at the top of every page: how to use the app, by job (owner, 2026-12-19).
  { key: "guide", href: "/staff/guide", label: "מדריך", group: "team", icon: "CircleHelp", allow: () => true, inMenu: () => false },
  // The owner's "עוד" tab: every other page, by topic.
  { key: "more", href: "/staff/more", label: "עוד", group: "overview", icon: "LayoutGrid", allow: isOwner, inMenu: () => false },
  // Who works is set in "ניהול השבוע" (pay page). The ops manager works on Friday only: no scheduling, no team (owner, 2026-12-28).
  { key: "schedule", href: "/staff/schedule", label: "לוח משמרות שבועי", group: "team", icon: "CalendarDays", allow: isOwner, inMenu: () => false },
  { key: "team", href: "/staff/team", label: "עובדים", group: "team", icon: "UserCog", allow: isOwner },

  { key: "money", href: "/staff/money", label: "כסף", group: "money", icon: "Wallet", allow: isOwner },
  { key: "expenses", href: "/staff/expenses", label: "הוצאות", group: "money", icon: "Receipt", allow: isOwner },
  { key: "payroll", href: "/staff/payroll", label: "שכר", group: "money", icon: "HandCoins", allow: isOwner, inMenu: () => false },

  { key: "products", href: "/staff/products", label: "זרים", group: "products", icon: "Flower2", allow: isOwner, inMenu: () => false },
  { key: "inventory", href: "/staff/inventory", label: "מלאי", group: "products", icon: "Package", allow: isOwnerOrOps, inMenu: () => false },

  { key: "customers", href: "/staff/customers", label: "לקוחות", group: "marketing", icon: "Users", allow: isOwner },
  { key: "marketing", href: "/staff/marketing", label: "נתוני שיווק", group: "marketing", icon: "TrendingUp", allow: isOwner },
  { key: "marketing_links", href: "/staff/marketing/links", label: "קישורי מעקב", group: "marketing", icon: "Link", allow: isOwner },
  { key: "marketing_whatsapp", href: "/staff/marketing/whatsapp", label: "הודעות וואטסאפ", group: "marketing", icon: "MessageCircle", allow: isOwner },
  { key: "marketing_push", href: "/staff/marketing/push", label: "התראות ובאנר", group: "marketing", icon: "Bell", allow: isOwner },

  { key: "settings", href: "/staff/settings", label: "הגדרות", group: "settings", icon: "Settings", allow: isOwner },
];

export function getSection(key: SectionKey): Section {
  const s = SECTIONS.find((x) => x.key === key);
  if (!s) throw new Error(`Unknown staff section: ${key}`);
  return s;
}

export function canAccess(who: StaffIdentity, key: SectionKey): boolean {
  return getSection(key).allow(who);
}

export function allowedSections(who: StaffIdentity): Section[] {
  return SECTIONS.filter((s) => s.allow(who));
}

/** What the side menu lists for this person. */
export function menuSections(who: StaffIdentity): Section[] {
  return allowedSections(who).filter((s) => !s.inMenu || s.inMenu(who));
}

/** Where a staff member lands after login. */
export function homeHref(who: StaffIdentity): string {
  const preferred: Record<StaffRole, SectionKey[]> = {
    owner: ["dashboard"],
    ops_manager: ["stalls"],
    customer_manager: ["orders", "marketing_whatsapp"],
    marketing: ["orders", "marketing_whatsapp"],
    // A worker lands on "אזור אישי": the next shift with a button to it, asking for a Friday, pay and their link (owner, 2026-12-28).
    worker: ["me"],
  };
  const key = preferred[who.role]?.find((k) => canAccess(who, k));
  return key ? getSection(key).href : allowedSections(who)[0]?.href ?? "/staff/me";
}

/** Only owners change pay, prices, settings and other employees. */
export function canManageTeam(who: StaffIdentity): boolean {
  return hasRole(who, "owner");
}

/**
 * Who approves an order's payment (owner, 2026-12-28): owners always, and the
 * orders manager they chose (customer_manager, one person). The ops manager sees, edits and cancels
 * orders, but does not approve them.
 */
export function approvesOrders(who: StaffIdentity): boolean {
  return hasRole(who, "owner") || hasRole(who, "customer_manager");
}

export const APPROVE_FORBIDDEN = "רק הבעלים ואחראי ההזמנות יכולים לעשות את זה.";

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "מנהל ראשי",
  ops_manager: "מנהל תפעול",
  customer_manager: "אחראי הזמנות",
  marketing: "אחראי הזמנות",
  worker: "עובד",
};

export const WORK_TYPE_LABELS: Record<WorkType, string> = {
  stall_seller: "מוכר בדוכן",
  courier: "שליח",
  supply_runner: "איסוף מהספק",
  folder: "מקפל",
};
