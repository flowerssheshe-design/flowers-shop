// Pay by job type (owner, 2026-12-09): the owner sets the pay once per job
// (driver, ops manager, order manager, marketing, per order through the own
// link). Each employee gets their job's pay automatically; the owner can still
// give one employee their own pay. An employee "follows the default" when their
// pay equals what their job gives; changing a default moves only those.

export type PayDefaults = {
  /** Supply driver: per shift or per hour. */
  driver: { pay_type: "hourly" | "per_shift"; pay_rate: number } | null;
  /** Weekly pay for the responsibility. */
  ops_manager: number | null;
  customer_manager: number | null;
  marketing: number | null;
  /** Per completed website order through their own link: the order manager only. */
  order_pay: number | null;
};

export const EMPTY_PAY_DEFAULTS: PayDefaults = { driver: null, ops_manager: null, customer_manager: null, marketing: null, order_pay: null };

export const PAY_DEFAULTS_KEY = "pay_defaults";

export type PayValues = {
  pay_type: "hourly" | "per_shift" | null;
  pay_rate: number | null;
  responsibility_pay: number | null;
  order_pay: number | null;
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
      return { ...EMPTY_PAY_DEFAULTS };
    }
  }
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>)) v = (v as Record<string, unknown>).value;
  if (!v || typeof v !== "object") return { ...EMPTY_PAY_DEFAULTS };
  const o = v as Record<string, unknown>;
  const d = o.driver as Record<string, unknown> | null | undefined;
  const rate = num(d?.pay_rate);
  const type = d?.pay_type === "hourly" || d?.pay_type === "per_shift" ? d.pay_type : null;
  return {
    driver: type && rate !== null ? { pay_type: type, pay_rate: rate } : null,
    ops_manager: num(o.ops_manager),
    customer_manager: num(o.customer_manager),
    marketing: num(o.marketing),
    order_pay: num(o.order_pay),
  };
}

/** What this employee's jobs give. Owners get nothing. Several responsibilities: the highest. */
export function defaultPayFor(e: JobOf, d: PayDefaults): PayValues {
  const roles = rolesOf(e);
  if (roles.includes("owner")) return { pay_type: null, pay_rate: null, responsibility_pay: null, order_pay: null };
  const driver = (e.work_types ?? []).includes("supply_runner") ? d.driver : null;
  const resp = RESP_KEYS.filter((k) => roles.includes(k))
    .map((k) => d[k])
    .filter((n): n is number => n !== null);
  return {
    pay_type: driver?.pay_type ?? null,
    pay_rate: driver?.pay_rate ?? null,
    responsibility_pay: resp.length ? Math.max(...resp) : null,
    order_pay: roles.includes("customer_manager") ? d.order_pay : null,
  };
}

const same = (a: number | null, b: number | null) => (a ?? 0) === (b ?? 0);

/** Pay equal to what the job gives (empty counts as 0). */
export function samePay(a: PayValues, b: PayValues): boolean {
  const typeA = a.pay_rate ? a.pay_type : null;
  const typeB = b.pay_rate ? b.pay_type : null;
  return typeA === typeB && same(a.pay_rate, b.pay_rate) && same(a.responsibility_pay, b.responsibility_pay) && same(a.order_pay, b.order_pay);
}

export function payValuesOf(e: { pay_type?: unknown; pay_rate?: unknown; responsibility_pay?: unknown; order_pay?: unknown }): PayValues {
  return {
    pay_type: e.pay_type === "hourly" || e.pay_type === "per_shift" ? e.pay_type : null,
    pay_rate: num(e.pay_rate),
    responsibility_pay: num(e.responsibility_pay),
    order_pay: num(e.order_pay),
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
  const out: { id: string; pay: PayValues }[] = [];
  for (const e of employees) {
    if (!samePay(e.pay, defaultPayFor(e, before))) continue;
    const next = defaultPayFor(e, after);
    if (!samePay(e.pay, next)) out.push({ id: e.id, pay: next });
  }
  return out;
}
