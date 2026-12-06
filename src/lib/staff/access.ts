// Who can open which part of the staff area. Shared by the nav (client),
// the staff layout and every /api/staff/* route, so keep it free of
// server-only imports.

/**
 * Responsibilities (docs/stock-plan.md, section 3): owner, מנהל תפעול
 * (ops_manager) and אחראי לקוחות ואתר (customer_manager). "marketing" is the
 * old name of customer_manager, still read until migration 057 converts it.
 */
export type StaffRole = "owner" | "ops_manager" | "customer_manager" | "marketing" | "worker";
export type WorkType = "stall_seller" | "courier" | "supply_runner";

export type StaffIdentity = {
  /** The primary responsibility (owner > ops_manager > customer_manager > worker). */
  role: StaffRole;
  /** Every responsibility the person has. Missing on old sessions: falls back to role. */
  roles?: string[];
  work_types: string[];
  /** This week's "אחראי דוכנים" for Friday (set in the schedule; default the ops manager). */
  stalls_lead?: boolean;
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
const isOwnerOrCustomers = (w: StaffIdentity) => isOwner(w) || isCustomerManager(w);
// Website orders: payments, preparing, the customers' WhatsApp.
const handlesOrders = (w: StaffIdentity) => isOwnerOrOps(w) || isCustomerManager(w);
// Friday closing: the ops manager by default, or whoever is this week's stalls lead.
const closesFriday = (w: StaffIdentity) => isOwnerOrOps(w) || w.stalls_lead === true;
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
  { key: "dashboard", href: "/staff", label: "השבוע עכשיו", group: "overview", icon: "LayoutDashboard", allow: isOwner },
  { key: "summary", href: "/staff/summary", label: "סיכום שבוע", group: "overview", icon: "Newspaper", allow: isOwner },
  { key: "tasks", href: "/staff/tasks", label: "משימות", group: "overview", icon: "ListChecks", allow: isOwnerOrOps },

  { key: "stall", href: "/staff/stall", label: "מכירה בדוכן", group: "stall", icon: "ShoppingBasket", allow: hasWork("stall_seller") },
  { key: "closing", href: "/staff/closing", label: "סגירת שישי", group: "stall", icon: "ClipboardCheck", allow: closesFriday },
  { key: "stalls", href: "/staff/stalls", label: "ניהול דוכנים ושיבוץ", group: "stall", icon: "Store", allow: isOwnerOrOps },

  { key: "orders", href: "/staff/orders", label: "הזמנות לקוחות", group: "orders", icon: "ClipboardList", allow: handlesOrders },
  { key: "deliveries", href: "/staff/deliveries", label: "משלוחים", group: "orders", icon: "Bike", allow: hasWork("courier") },
  { key: "supply", href: "/staff/supply", label: "איסוף מהספק", group: "orders", icon: "PackageOpen", allow: hasWork("supply_runner") },
  // Quantities only (supplier prices stay the owner's): the ops manager sends it on Tuesday.
  { key: "supplier", href: "/staff/supplier", label: "רשימה לספק", group: "orders", icon: "Truck", allow: isOwnerOrOps },

  // Opened from the name at the bottom of the menu, not listed in it.
  { key: "me", href: "/staff/me", label: "האזור האישי", group: "team", icon: "UserRound", allow: () => true, inMenu: () => false },
  // The shift manager staffs Friday from "ניהול דוכנים"; the full weekly grid is for owners.
  { key: "schedule", href: "/staff/schedule", label: "לוח משמרות שבועי", group: "team", icon: "CalendarDays", allow: isOwnerOrOps, inMenu: isOwner },
  { key: "team", href: "/staff/team", label: "עובדים", group: "team", icon: "UserCog", allow: isOwnerOrOps },

  { key: "money", href: "/staff/money", label: "כסף", group: "money", icon: "Wallet", allow: isOwner },
  { key: "expenses", href: "/staff/expenses", label: "הוצאות", group: "money", icon: "Receipt", allow: isOwner },
  { key: "payroll", href: "/staff/payroll", label: "שכר", group: "money", icon: "HandCoins", allow: isOwner },

  { key: "products", href: "/staff/products", label: "זרים ומחירים", group: "products", icon: "Flower2", allow: isOwner },
  { key: "inventory", href: "/staff/inventory", label: "מלאי", group: "products", icon: "Package", allow: isOwnerOrOps },

  { key: "customers", href: "/staff/customers", label: "לקוחות", group: "marketing", icon: "Users", allow: isOwner },
  { key: "marketing", href: "/staff/marketing", label: "נתוני שיווק", group: "marketing", icon: "TrendingUp", allow: isOwnerOrCustomers },
  { key: "marketing_links", href: "/staff/marketing/links", label: "קישורי מעקב", group: "marketing", icon: "Link", allow: isOwnerOrCustomers },
  { key: "marketing_whatsapp", href: "/staff/marketing/whatsapp", label: "הודעות וואטסאפ", group: "marketing", icon: "MessageCircle", allow: isOwnerOrCustomers },
  { key: "marketing_push", href: "/staff/marketing/push", label: "התראות ובאנר", group: "marketing", icon: "Bell", allow: isOwnerOrCustomers },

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
    ops_manager: ["tasks", "orders", "schedule"],
    customer_manager: ["orders", "marketing_whatsapp"],
    marketing: ["orders", "marketing_whatsapp"],
    // A worker lands on their own tool, then "my area".
    worker: ["stall", "deliveries", "supply", "me"],
  };
  const key = preferred[who.role]?.find((k) => canAccess(who, k));
  return key ? getSection(key).href : allowedSections(who)[0]?.href ?? "/staff/me";
}

/** Only owners change pay, prices, settings and other employees. */
export function canManageTeam(who: StaffIdentity): boolean {
  return hasRole(who, "owner");
}

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "מנהל ראשי",
  ops_manager: "מנהל תפעול",
  customer_manager: "אחראי לקוחות ואתר",
  marketing: "אחראי לקוחות ואתר",
  worker: "עובד",
};

export const WORK_TYPE_LABELS: Record<WorkType, string> = {
  stall_seller: "מוכר בדוכן",
  courier: "שליח",
  supply_runner: "איסוף מהספק",
};
