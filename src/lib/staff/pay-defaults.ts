// Pay by job type (owner, 2026-12-09): the owner sets the pay once per job
// (driver, ops manager, order manager, marketing, per order through the own
// link). Each employee gets their job's pay automatically; the owner can still
// give one employee their own pay. An employee "follows the default" when their
// pay equals what their job gives; changing a default moves only those.

/** A rate per hour or per shift. */
export type RatedPay = { pay_type: "hourly" | "per_shift"; pay_rate: number };

export type PayDefaults = {
  /** Supplier pickup ("איסוף מהספק"): per shift or per hour. */
  driver: { pay_type: "hourly" | "per_shift"; pay_rate: number } | null;
  /** Folding the stalls at the end of Friday ("מקפל דוכנים"); empty = like the pickup. */
  folder?: { pay_type: "hourly" | "per_shift"; pay_rate: number } | null;
  /** Weekly pay for the responsibility. */
  ops_manager: number | null;
  customer_manager: number | null;
  marketing: number | null;
  /** Per completed website order through their own link: every worker (owner, 2026-12-28). */
  order_pay: number | null;
  /**
   * Stall sellers and the courier are paid from the week's budget, so their
   * pay is never copied to the employee: it is read when the week is saved
   * ("ניהול השבוע", see owner/week-plan.ts).
   */
  seller?: RatedPay | null;
  /** The courier, for the whole Friday. */
  courier?: number | null;
  /** One person's own pay instead of the job's, by employee id. */
  seller_own?: Record<string, RatedPay>;
  courier_own?: Record<string, number>;
};

export const EMPTY_PAY_DEFAULTS: PayDefaults = {
  driver: null,
  folder: null,
  ops_manager: null,
  customer_manager: null,
  marketing: null,
  order_pay: null,
  seller: null,
  courier: null,
  seller_own: {},
  courier_own: {},
};

const emptyDefaults = (): PayDefaults => ({ ...EMPTY_PAY_DEFAULTS, seller_own: {}, courier_own: {} });

export const PAY_DEFAULTS_KEY = "pay_defaults";
/**
 * Seller and courier pay have their own row. The older version of the site
 * writes the whole "pay_defaults" row without them, which would erase them.
 * Private, like pay_defaults: never add either key to the public settings.
 */
export const WEEK_PAY_KEY = "week_pay_defaults";

/** The part saved under WEEK_PAY_KEY. */
export type WeekPay = Required<Pick<PayDefaults, "seller" | "courier" | "seller_own" | "courier_own">>;

export type PayValues = {
  pay_type: "hourly" | "per_shift" | null;
  pay_rate: number | null;
  responsibility_pay: number | null;
  order_pay: number | null;
  /** Folding's own rate; left out for someone who doesn't fold. */
  fold_pay_type?: "hourly" | "per_shift" | null;
  fold_pay_rate?: number | null;
};

export type JobOf = { role: string; roles?: string[] | null; work_types?: string[] | null };

const RESP_KEYS = ["ops_manager", "customer_manager", "marketing"] as const;

function rolesOf(e: JobOf): string[] {
  const roles = Array.isArray(e.roles) ? e.roles : [];
  return roles.includes(e.role) ? roles : [e.role, ...roles];
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

/** Reads the saved value (any shape) into PayDefaults; unknown parts are empty. */
export function parsePayDefaults(raw: unknown): PayDefaults {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return emptyDefaults();
    }
  }
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>)) v = (v as Record<string, unknown>).value;
  if (!v || typeof v !== "object") return emptyDefaults();
  const o = v as Record<string, unknown>;
  const rated = (x: unknown): RatedPay | null => {
    const r = x as Record<string, unknown> | null | undefined;
    const rate = num(r?.pay_rate);
    const type = r?.pay_type === "hourly" ? "hourly" : r?.pay_type === "per_shift" ? "per_shift" : null;
    return type && rate !== null ? { pay_type: type, pay_rate: rate } : null;
  };
  // Own pay by employee id; invalid values are dropped.
  const own = <V>(x: unknown, read: (v: unknown) => V | null): Record<string, V> => {
    const out: Record<string, V> = {};
    if (!x || typeof x !== "object" || Array.isArray(x)) return out;
    for (const [id, raw] of Object.entries(x)) {
      const value = read(raw);
      if (value !== null) out[id.toLowerCase()] = value;
    }
    return out;
  };
  return {
    driver: rated(o.driver),
    folder: rated(o.folder),
    ops_manager: num(o.ops_manager),
    customer_manager: num(o.customer_manager),
    marketing: num(o.marketing),
    order_pay: num(o.order_pay),
    seller: rated(o.seller),
    courier: num(o.courier),
    seller_own: own(o.seller_own, rated),
    courier_own: own(o.courier_own, num),
  };
}

export function weekPayOf(d: PayDefaults): WeekPay {
  return { seller: d.seller ?? null, courier: d.courier ?? null, seller_own: d.seller_own ?? {}, courier_own: d.courier_own ?? {} };
}

/** The part saved under PAY_DEFAULTS_KEY. */
function jobPayOf(d: PayDefaults) {
  const { seller: _s, courier: _c, seller_own: _so, courier_own: _co, ...jobs } = d;
  return jobs;
}

/** The two saved rows as one. Without the second row, the first may still hold its fields (saved before they were split). */
export function joinPayDefaults(jobs: unknown, week: unknown): PayDefaults {
  const base = parsePayDefaults(jobs);
  return week === null || week === undefined ? base : { ...base, ...weekPayOf(parsePayDefaults(week)) };
}

/** Same content, whatever the order of the keys (the database doesn't keep it). */
function sameContent(a: unknown, b: unknown): boolean {
  const plain = (v: unknown): unknown =>
    v && typeof v === "object" ? Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, plain(x)]) : v ?? null;
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b));
}

/**
 * The rows to write for a change of the pay, only those that changed. The
 * seller and courier row is first: once it exists, the other one can't take
 * their pay with it.
 */
export function payDefaultsWrites(before: PayDefaults, after: PayDefaults, hasWeekRow: boolean): { key: string; value: unknown }[] {
  const out: { key: string; value: unknown }[] = [];
  const week = weekPayOf(after);
  const jobs = !sameContent(jobPayOf(before), jobPayOf(after));
  const kept = !hasWeekRow && !sameContent(week, weekPayOf(EMPTY_PAY_DEFAULTS));
  if (!sameContent(weekPayOf(before), week) || (jobs && kept)) out.push({ key: WEEK_PAY_KEY, value: week });
  if (jobs) out.push({ key: PAY_DEFAULTS_KEY, value: jobPayOf(after) });
  return out;
}

/** What a stall seller gets: their own pay (0 counts), else the job's; null = not set. */
export function sellerPayFor(d: PayDefaults, employeeId: string): { type: "hourly" | "per_shift"; rate: number } | null {
  const pay = d.seller_own?.[employeeId] ?? d.seller ?? null;
  return pay ? { type: pay.pay_type, rate: pay.pay_rate } : null;
}

/** What the courier gets for the Friday: their own pay (0 counts), else the job's; null = not set. */
export function courierPayFor(d: PayDefaults, employeeId: string): number | null {
  return d.courier_own?.[employeeId] ?? d.courier ?? null;
}

/** What this employee's jobs give. Owners get nothing. Several responsibilities: the highest. */
export function defaultPayFor(e: JobOf, d: PayDefaults): PayValues {
  const roles = rolesOf(e);
  if (roles.includes("owner")) return { pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: null };
  const work = e.work_types ?? [];
  const folds = work.includes("folder");
  // Someone who only folds is paid like the pickup unless folding has its own rate.
  const driver = work.includes("supply_runner") || folds ? d.driver : null;
  const resp = RESP_KEYS.filter((k) => roles.includes(k))
    .map((k) => d[k])
    .filter((n): n is number => n !== null);
  return {
    pay_type: driver?.pay_type ?? null,
    pay_rate: driver?.pay_rate ?? null,
    responsibility_pay: resp.length ? Math.max(...resp) : null,
    order_pay: d.order_pay,
    ...(folds ? { fold_pay_type: d.folder?.pay_type ?? null, fold_pay_rate: d.folder?.pay_rate ?? null } : {}),
  };
}

const same = (a: number | null, b: number | null) => (a ?? 0) === (b ?? 0);

/** Pay equal to what the job gives (empty counts as 0). */
export function samePay(a: PayValues, b: PayValues): boolean {
  const typeA = a.pay_rate ? a.pay_type : null;
  const typeB = b.pay_rate ? b.pay_type : null;
  return PARTS.every((part) => samePart(a, b, part));
}

/** The pay parts, each set by its own job row. */
export type PayPart = "pickup" | "fold" | "responsibility" | "order";
const PARTS: PayPart[] = ["pickup", "fold", "responsibility", "order"];

/** One part equal (empty counts as 0; a type counts only with a rate). */
export function samePart(a: PayValues, b: PayValues, part: PayPart): boolean {
  if (part === "pickup") return (a.pay_rate ? a.pay_type : null) === (b.pay_rate ? b.pay_type : null) && same(a.pay_rate, b.pay_rate);
  if (part === "fold") {
    const ra = a.fold_pay_rate ?? null;
    const rb = b.fold_pay_rate ?? null;
    return (ra ? a.fold_pay_type ?? null : null) === (rb ? b.fold_pay_type ?? null : null) && same(ra, rb);
  }
  if (part === "responsibility") return same(a.responsibility_pay, b.responsibility_pay);
  return same(a.order_pay, b.order_pay);
}

/** `pay` with one part taken from `from`. */
export function withPart(pay: PayValues, from: PayValues, part: PayPart): PayValues {
  if (part === "pickup") return { ...pay, pay_type: from.pay_type, pay_rate: from.pay_rate };
  if (part === "fold") return { ...pay, fold_pay_type: from.fold_pay_type ?? null, fold_pay_rate: from.fold_pay_rate ?? null };
  if (part === "responsibility") return { ...pay, responsibility_pay: from.responsibility_pay };
  return { ...pay, order_pay: from.order_pay };
}

export function payValuesOf(e: {
  pay_type?: unknown;
  pay_rate?: unknown;
  responsibility_pay?: unknown;
  order_pay?: unknown;
  fold_pay_type?: unknown;
  fold_pay_rate?: unknown;
}): PayValues {
  return {
    pay_type: e.pay_type === "hourly" || e.pay_type === "per_shift" ? e.pay_type : null,
    pay_rate: num(e.pay_rate),
    responsibility_pay: num(e.responsibility_pay),
    order_pay: num(e.order_pay),
    ...(e.fold_pay_rate !== undefined || e.fold_pay_type !== undefined
      ? { fold_pay_type: e.fold_pay_type === "hourly" || e.fold_pay_type === "per_shift" ? e.fold_pay_type : null, fold_pay_rate: num(e.fold_pay_rate) }
      : {}),
  };
}

/**
 * After the defaults change from `before` to `after`: the employees who
 * followed the old defaults, with their new pay. Employees with their own pay
 * stay as they are.
 */
export function followersToUpdate<E extends JobOf & { id: string }>(
  employees: (E & { pay: PayValues })[],
  before: PayDefaults,
  after: PayDefaults,
): { id: string; pay: PayValues }[] {
  // Part by part: someone with their own pickup rate still follows the folding default, and so on.
  const out: { id: string; pay: PayValues }[] = [];
  for (const e of employees) {
    const old = defaultPayFor(e, before);
    const now = defaultPayFor(e, after);
    let pay = e.pay;
    for (const part of PARTS) {
      // No folding rate of their own (empty) = folding like the job, so it follows too.
      // The same for pay per order: whoever has none yet gets it when the owner sets or changes it.
      const follows =
        samePart(e.pay, old, part) ||
        (part === "fold" && "fold_pay_rate" in e.pay && e.pay.fold_pay_rate === null) ||
        (part === "order" && e.pay.order_pay === null && !samePart(old, now, part));
      if (follows && !samePart(e.pay, now, part)) pay = withPart(pay, now, part);
    }
    if (pay !== e.pay) out.push({ id: e.id, pay });
  }
  return out;
}
