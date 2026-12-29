import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ExpenseBucket } from "@/lib/expenses";
import type { WeekBudget } from "@/lib/staff/payroll";
import { buildPayContext, countHandled, emptyPayContext, type PayContext } from "@/lib/staff/pay-context";
import type {
  EmployeeRow,
  OrderRow,
  PayrollSnapshotRow,
  ProductRow,
  ShiftRow,
  StallRow,
  StallStockRow,
  SupplierLineRow,
} from "./week-math";

type Admin = ReturnType<typeof createAdminClient>;

export const ORDER_COLUMNS =
  "id, created_at, status, order_type, total_amount, delivery_fee, items, payment_method, stall_id, notes, customer_name, customer_phone, delivered_by, delivered_at, delivery_type, is_member, user_id";

/** Postgres / PostgREST error for a table that doesn't exist yet. */
export function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /does not exist|schema cache/i.test(err.message ?? "");
}

function fail(what: string, error: { message?: string } | null): never {
  throw new Error(`${what}: ${error?.message ?? "unknown error"}`);
}

export async function loadOrders(admin: Admin, from: Date, to: Date): Promise<OrderRow[]> {
  const run = (cols: string) =>
    admin
      .from("orders")
      .select(cols)
      .gte("created_at", from.toISOString())
      .lt("created_at", to.toISOString())
      .order("created_at", { ascending: true })
      .limit(10000);
  // The stall of a website order and pickup / delivery (later migrations); without them, the old columns.
  let { data, error } = await run(`${ORDER_COLUMNS}, pickup_stall_id, fulfillment_type`);
  if (error && /pickup_stall_id|fulfillment_type/.test(error.message ?? "")) ({ data, error } = await run(ORDER_COLUMNS));
  if (error) fail("orders", error);
  return (data ?? []) as unknown as OrderRow[];
}

export async function loadProducts(admin: Admin): Promise<ProductRow[]> {
  // order_mode comes with migration 042; fall back without it.
  const withMode = await admin
    .from("products")
    .select("id, title, cost_price, price_standard, default_order_qty, order_mode, is_active, sort_order")
    .order("sort_order", { ascending: true });
  if (!withMode.error) return (withMode.data ?? []) as ProductRow[];
  const { data, error } = await admin
    .from("products")
    .select("id, title, cost_price, price_standard, default_order_qty, is_active, sort_order")
    .order("sort_order", { ascending: true });
  if (error) {
    // default_order_qty may be missing before migration 031.
    const retry = await admin
      .from("products")
      .select("id, title, cost_price, price_standard, is_active, sort_order")
      .order("sort_order", { ascending: true });
    if (retry.error) fail("products", retry.error);
    return (retry.data ?? []) as ProductRow[];
  }
  return (data ?? []) as ProductRow[];
}

export async function loadExpenses(admin: Admin): Promise<ExpenseBucket[]> {
  const { data, error } = await admin
    .from("expenses")
    .select("amount, expense_type, expense_date, creation_date, created_at, is_active");
  if (error) fail("expenses", error);
  return (data ?? []) as ExpenseBucket[];
}

/**
 * Every employee with what pay needs. Newer columns (roles / deleted_at from
 * migration 037, responsibility_pay from 038) are dropped when the live table
 * doesn't have them yet.
 */
export const EMPLOYEE_PAY_SELECTS = [
  "id, full_name, role, roles, pay_type, pay_rate, is_active, deleted_at, responsibility_pay, order_pay, fold_pay_type, fold_pay_rate",
  "id, full_name, role, roles, pay_type, pay_rate, is_active, deleted_at, responsibility_pay, order_pay",
  "id, full_name, role, roles, pay_type, pay_rate, is_active, deleted_at, responsibility_pay",
  "id, full_name, role, roles, pay_type, pay_rate, is_active, deleted_at",
  "id, full_name, role, pay_type, pay_rate, is_active",
] as const;

export async function loadEmployees(admin: Admin): Promise<EmployeeRow[]> {
  let lastError: { message?: string } | null = null;
  for (const columns of EMPLOYEE_PAY_SELECTS) {
    const { data, error } = await admin.from("employees").select(columns);
    if (!error) return (data ?? []) as unknown as EmployeeRow[];
    lastError = error;
  }
  fail("employees", lastError);
}

export async function loadShifts(admin: Admin, fromDate: string, toDate: string): Promise<ShiftRow[]> {
  const { data, error } = await admin
    .from("shifts")
    .select("id, work_date, start_time, end_time, shift_type, stall_id, employee_id")
    .gte("work_date", fromDate)
    .lte("work_date", toDate);
  if (error) fail("shifts", error);
  return (data ?? []) as ShiftRow[];
}

export async function loadStalls(admin: Admin): Promise<StallRow[]> {
  const { data, error } = await admin.from("stalls").select("id, name, location, is_active, is_open, sort_order");
  if (error) fail("stalls", error);
  return (data ?? []) as StallRow[];
}

export async function loadStallStock(admin: Admin): Promise<StallStockRow[]> {
  const { data, error } = await admin.from("stall_inventory").select("stall_id, product_id, stock, initial_stock");
  if (error) fail("stall_inventory", error);
  return (data ?? []) as StallStockRow[];
}

export type BusinessWeekRow = {
  week_start: string;
  supplier_order_at: string;
  supplier_ordered_at: string | null;
  closed_at: string | null;
  /** A closed week opened again for editing (migration 052). */
  reopened_at?: string | null;
  /** Left out of the money pages (migration 052). */
  removed_at?: string | null;
  /** Manual corrections from the week edit window (migration 052). */
  revenue_adjust?: number | string | null;
  supplier_adjust?: number | string | null;
  expenses_adjust?: number | string | null;
  adjust_note?: string | null;
};

export async function loadBusinessWeeks(admin: Admin, weekStarts: string[]): Promise<BusinessWeekRow[]> {
  if (weekStarts.length === 0) return [];
  const run = (cols: string) => admin.from("business_weeks").select(cols).in("week_start", weekStarts);
  // Newer columns step down one migration at a time (052 corrections, 052 reopen/remove, base).
  const base = "week_start, supplier_order_at, supplier_ordered_at, closed_at";
  let { data, error } = await run(`${base}, reopened_at, removed_at, revenue_adjust, supplier_adjust, expenses_adjust, adjust_note`);
  if (error) ({ data, error } = await run(`${base}, reopened_at, removed_at`));
  if (error) ({ data, error } = await run(base));
  if (error) fail("business_weeks", error);
  return (data ?? []) as unknown as BusinessWeekRow[];
}

export async function loadSupplierLines(
  admin: Admin,
  weekStarts: string[],
): Promise<(SupplierLineRow & { week_start: string })[]> {
  if (weekStarts.length === 0) return [];
  // With the free ones (migration 050).
  const withFree = await admin
    .from("supplier_order_lines")
    .select("week_start, product_id, preorder_qty, extra_qty, final_qty, order_mode, received_qty, unit_cost, free_qty")
    .in("week_start", weekStarts);
  if (!withFree.error) return (withFree.data ?? []) as (SupplierLineRow & { week_start: string })[];
  // With what really came and what was paid (migration 046).
  const withReceipts = await admin
    .from("supplier_order_lines")
    .select("week_start, product_id, preorder_qty, extra_qty, final_qty, order_mode, received_qty, unit_cost")
    .in("week_start", weekStarts);
  if (!withReceipts.error) return (withReceipts.data ?? []) as (SupplierLineRow & { week_start: string })[];
  const withMode = await admin
    .from("supplier_order_lines")
    .select("week_start, product_id, preorder_qty, extra_qty, final_qty, order_mode")
    .in("week_start", weekStarts);
  if (!withMode.error) return (withMode.data ?? []) as (SupplierLineRow & { week_start: string })[];
  // Before migration 042 there is no order_mode.
  const { data, error } = await admin
    .from("supplier_order_lines")
    .select("week_start, product_id, preorder_qty, extra_qty, final_qty")
    .in("week_start", weekStarts);
  if (error) fail("supplier_order_lines", error);
  return (data ?? []) as (SupplierLineRow & { week_start: string })[];
}

const SNAPSHOT = "week_start, employee_id, hours, shifts_count, deliveries_count, amount";
/** The parts of the amount (migration 066). */
const SNAPSHOT_066 = "responsibility_amount, orders_count, orders_amount";

export async function loadPayrollWeeks(admin: Admin, weekStarts: string[]): Promise<PayrollSnapshotRow[]> {
  if (weekStarts.length === 0) return [];
  const run = (cols: string) => admin.from("payroll_weeks").select(cols).in("week_start", weekStarts);
  let { data, error } = await run(`${SNAPSHOT}, ${SNAPSHOT_066}`);
  if (error && /orders_|responsibility_amount/.test(error.message ?? "")) ({ data, error } = await run(SNAPSHOT));
  if (error) fail("payroll_weeks", error);
  return (data ?? []) as unknown as PayrollSnapshotRow[];
}

/**
 * Weekly pay budgets and the ops manager's split, per week_start. Tolerates
 * the tables not existing yet (before migration 036): returns an empty map.
 */
export async function loadBudgets(admin: Admin, weekStarts: string[]): Promise<Map<string, WeekBudget>> {
  const out = new Map<string, WeekBudget>();
  if (weekStarts.length === 0) return out;
  const [budgets, allocations] = await Promise.all([
    admin.from("weekly_budgets").select("week_start, amount").in("week_start", weekStarts),
    admin.from("weekly_pay_allocations").select("week_start, employee_id, amount").in("week_start", weekStarts),
  ]);
  if (budgets.error || allocations.error) {
    console.error("loadBudgets:", budgets.error ?? allocations.error);
    return out;
  }
  for (const w of weekStarts) out.set(w, { weekStart: w, amount: null, allocations: new Map() });
  for (const b of (budgets.data ?? []) as { week_start: string; amount: number | string }[]) {
    out.get(b.week_start)!.amount = Number(b.amount) || 0;
  }
  for (const a of (allocations.data ?? []) as { week_start: string; employee_id: string; amount: number | string }[]) {
    out.get(a.week_start)?.allocations.set(a.employee_id, Number(a.amount) || 0);
  }
  return out;
}

/** Creates the business_weeks row for a week if it does not exist yet. */
export async function ensureBusinessWeek(admin: Admin, weekStart: string, supplierOrderAt: Date): Promise<void> {
  const { error } = await admin
    .from("business_weeks")
    .upsert(
      { week_start: weekStart, supplier_order_at: supplierOrderAt.toISOString() },
      { onConflict: "week_start", ignoreDuplicates: true },
    );
  if (error) fail("business_weeks", error);
}

/** Every weekly budget and its split, per week_start (empty before migration 036). */
export async function loadAllBudgets(admin: Admin): Promise<Map<string, WeekBudget>> {
  const { data, error } = await admin.from("weekly_budgets").select("week_start").limit(5000);
  if (error) {
    console.error("loadAllBudgets:", error);
    return new Map();
  }
  const weeks = ((data ?? []) as { week_start: string }[]).map((r) => String(r.week_start).slice(0, 10));
  return loadBudgets(admin, weeks);
}

/** Every payroll_weeks snapshot (all closed weeks), for the pay summary. */
export async function loadAllPayrollWeeks(admin: Admin): Promise<PayrollSnapshotRow[]> {
  const run = (cols: string) => admin.from("payroll_weeks").select(cols).order("week_start", { ascending: true }).limit(20000);
  let { data, error } = await run(`${SNAPSHOT}, ${SNAPSHOT_066}`);
  if (error && /orders_|responsibility_amount/.test(error.message ?? "")) ({ data, error } = await run(SNAPSHOT));
  if (error) fail("payroll_weeks", error);
  return (data ?? []) as unknown as PayrollSnapshotRow[];
}

/**
 * Pay history (employee_pay_history) and one-off payments (payroll_entries),
 * for computePayroll(..., ctx). Tolerates the tables not existing yet (before
 * migration 039): returns an empty context, so pay uses the employee columns.
 * `employeeId` limits both to one employee, for "my area".
 * `strict` (week close): any other error throws instead of falling back, so a
 * snapshot is never written with the wrong rates. `asOf` (week close): the
 * day the link orders are counted by, instead of today.
 */
export async function loadPayContext(
  admin: Admin,
  opts: { employeeId?: string; strict?: boolean; asOf?: string } = {},
): Promise<PayContext> {
  const historyQuery = (cols: string) => {
    const q = admin.from("employee_pay_history").select(cols).order("effective_week", { ascending: true }).limit(20000);
    return opts.employeeId ? q.eq("employee_id", opts.employeeId) : q;
  };
  // Links that belong to an employee (migration 060), for pay per order through them.
  let linksQuery = admin.from("tracking_links").select("id, employee_id").not("employee_id", "is", null);
  if (opts.employeeId) linksQuery = linksQuery.eq("employee_id", opts.employeeId);
  // Website orders that came through a link; which of them earned their pay is decided in countHandled.
  const handledQuery = (cols: string) =>
    admin
      .from("orders")
      .select(cols)
      .in("status", ["completed", "approved", "archived", "pending_payment"])
      .neq("order_type", "stall")
      .not("tracking_link_id", "is", null)
      // Newest first: if the server caps the rows, the open weeks are the ones that stay.
      .order("created_at", { ascending: false })
      .limit(50000);
  const entriesQuery = (cols: string) => {
    const q = admin.from("payroll_entries").select(cols).order("week_start", { ascending: true }).limit(20000);
    return opts.employeeId ? q.eq("employee_id", opts.employeeId) : q;
  };
  let [history, entries, links, handled] = await Promise.all([
    historyQuery("employee_id, effective_week, pay_type, pay_rate, responsibility_pay, order_pay, fold_pay_type, fold_pay_rate"),
    entriesQuery("id, week_start, employee_id, payee_name, description, amount"),
    linksQuery,
    handledQuery("tracking_link_id, created_at, customer_phone, status, for_friday, status_before_archive"),
  ]);
  // fold_pay_* come with migration 062, order_pay with 060, for_friday with 058.
  if (history.error && /fold_pay/.test(history.error.message ?? "")) {
    history = await historyQuery("employee_id, effective_week, pay_type, pay_rate, responsibility_pay, order_pay");
  }
  if (history.error && /order_pay/.test(history.error.message ?? "")) {
    history = await historyQuery("employee_id, effective_week, pay_type, pay_rate, responsibility_pay");
  }
  // status_before_archive comes with migration 065.
  if (handled.error && /status_before_archive/.test(handled.error.message ?? "")) handled = await handledQuery("tracking_link_id, created_at, customer_phone, status, for_friday");
  if (handled.error && /for_friday/.test(handled.error.message ?? "")) handled = await handledQuery("tracking_link_id, created_at, customer_phone, status");
  // Before migration 060 no link has an employee: nobody gets pay per order.
  const linkOwner = new Map<string, string>();
  if (!links.error) for (const l of (links.data ?? []) as { id: string; employee_id: string }[]) linkOwner.set(String(l.id), String(l.employee_id));
  else if (!/employee_id/.test(links.error.message ?? "")) console.error("loadPayContext links:", links.error);
  // An order a worker made for their own phone is not paid (link-pay.ts).
  const phones = new Map<string, string | null>();
  if (linkOwner.size > 0) {
    const { data, error } = await admin.from("employees").select("id, phone").in("id", Array.from(new Set(linkOwner.values())));
    if (error) {
      if (opts.strict) fail("link owners' phones", error);
      console.error("loadPayContext phones:", error);
    }
    for (const e of (data ?? []) as { id: string; phone: string | null }[]) phones.set(String(e.id), e.phone);
  }
  // payee_name comes with migration 052.
  if (entries.error && /payee_name/.test(entries.error.message ?? "")) entries = await entriesQuery("id, week_start, employee_id, description, amount");
  const error = history.error ?? entries.error;
  if (error) {
    if (opts.strict && !isMissingTableError(error)) fail("pay history", error);
    console.error("loadPayContext:", error);
    return emptyPayContext();
  }
  if (handled.error && linkOwner.size > 0) {
    // Without the counts nobody gets pay per order: a week close must not snapshot that.
    if (opts.strict) fail("handled orders", handled.error);
    console.error("loadPayContext handled orders:", handled.error);
  }
  const ctx = buildPayContext(
    (history.data ?? []) as unknown as Parameters<typeof buildPayContext>[0],
    (entries.data ?? []) as unknown as Parameters<typeof buildPayContext>[1],
  );
  const linkOrders = (handled.error ? [] : handled.data ?? []) as unknown as Parameters<typeof countHandled>[0];
  ctx.handled = countHandled(linkOrders, linkOwner, phones, opts.asOf);
  ctx.coming = countHandled(linkOrders, linkOwner, phones, opts.asOf, true);
  return ctx;
}

/**
 * The weekly pay budget stays the same from week to week until an owner
 * changes it: if this week has no budget yet, it gets the last week's amount
 * (only the amount; the split starts empty). Never throws.
 */
export async function carryBudgetForward(admin: Admin, weekStart: string): Promise<void> {
  try {
    const { data: cur, error } = await admin.from("weekly_budgets").select("week_start").eq("week_start", weekStart).maybeSingle();
    if (error || cur) return;
    const { data: prev } = await admin
      .from("weekly_budgets")
      .select("amount")
      .lt("week_start", weekStart)
      .order("week_start", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!prev) return;
    await admin
      .from("weekly_budgets")
      .upsert({ week_start: weekStart, amount: Number(prev.amount) || 0, updated_at: new Date().toISOString() }, { onConflict: "week_start", ignoreDuplicates: true });
  } catch (e) {
    console.error("carryBudgetForward:", e);
  }
}
