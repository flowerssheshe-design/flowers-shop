import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { addDays, businessWeekOf, currentBusinessWeek, israelTimeToDate, type BusinessWeek } from "@/lib/staff/week";
import { exclusionKey } from "./payments";
import { buildMoneyReport, type MoneyWeek } from "./money";
import {
  loadBudgets,
  loadBusinessWeeks,
  loadEmployees,
  loadExpenses,
  loadOrders,
  loadPayContext,
  loadPayrollWeeks,
  loadProducts,
  loadShifts,
  loadSupplierLines,
} from "./data";
import { computePayroll, deliveriesByEmployee, orderChannel, weekWindow, type OrderRow } from "./week-math";
import { WeekActionError, payrollSnapshots } from "./week-close";
import { supabaseWeekCloseStore } from "./week-close-store";

// The week edit page (/staff/money/week/[weekStart]): orders and sales,
// supplier lines, budget and pay of a PAST week. Nothing here moves the live
// stock: a past week's bouquets are long gone, so only its money changes.

type Admin = ReturnType<typeof createAdminClient>;

export type PastWeek = {
  admin: Admin;
  week: BusinessWeek;
  window: { from: Date; to: Date };
  closed: boolean;
  isCurrent: boolean;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A past (or the current, read-only) business week. Edits refuse the current week. */
export async function pastWeek(weekStart: string, opts: { forEdit: boolean }): Promise<PastWeek> {
  const admin = createAdminClient();
  const settings = await getServerSettings();
  const now = new Date();
  const week = businessWeekOf(weekStart, settings, now);
  if (week.weekStart !== weekStart) throw new WeekActionError("שבוע לא תקין.");
  const current = currentBusinessWeek(settings, now);
  if (weekStart > current.weekStart) throw new WeekActionError("השבוע הזה עוד לא התחיל.");
  const isCurrent = weekStart === current.weekStart;
  if (opts.forEdit && isCurrent) throw new WeekActionError("את השבוע הנוכחי עורכים במסכים הרגילים (הזמנות, ספק, סידור).");
  const { data } = await admin.from("business_weeks").select("closed_at").eq("week_start", weekStart).maybeSingle();
  return {
    admin,
    week,
    window: weekWindow(week, settings),
    closed: Boolean((data as { closed_at?: string | null } | null)?.closed_at),
    isCurrent,
  };
}

// ---------- The week's numbers (same calculation as the money page) ----------

export async function loadWeekMoney(weekStart: string, opts: { keepLines?: boolean } = {}): Promise<MoneyWeek> {
  const w = await pastWeek(weekStart, { forEdit: false });
  const settings = await getServerSettings();
  const starts = [weekStart];
  const [orders, products, expenses, employees, shifts, snapshots, businessWeeks, supplierLines, budgets, ctx, exRes] = await Promise.all([
    loadOrders(w.admin, w.window.from, w.window.to),
    loadProducts(w.admin),
    loadExpenses(w.admin),
    loadEmployees(w.admin),
    loadShifts(w.admin, weekStart, w.week.weekEnd),
    loadPayrollWeeks(w.admin, starts),
    loadBusinessWeeks(w.admin, starts),
    loadSupplierLines(w.admin, starts),
    loadBudgets(w.admin, starts),
    loadPayContext(w.admin),
    w.admin.from("payroll_exclusions").select("week_start, employee_id, part").eq("week_start", weekStart),
  ]);
  const exclusions = new Set(
    ((exRes.error ? [] : exRes.data ?? []) as { week_start: string; employee_id: string; part: string }[]).map((x) =>
      exclusionKey(String(x.week_start).slice(0, 10), String(x.employee_id), String(x.part)),
    ),
  );
  const [one] = buildMoneyReport({
    current: w.week,
    settings,
    now: new Date(),
    weeks: 1,
    orders,
    products,
    expenses,
    employees,
    shifts,
    payrollSnapshots: snapshots,
    businessWeeks,
    supplierLines,
    budgets,
    ctx,
    exclusions,
  });
  return { ...one, isCurrent: w.isCurrent, payrollLines: opts.keepLines ? one.payrollLines : [] };
}

// ---------- Orders and sales ----------

export type WeekOrderView = {
  id: string;
  created_at: string;
  name: string;
  channel: "preorder" | "live" | "manual" | "stall";
  status: string;
  payment_method: string | null;
  total_amount: number;
  items: string;
};

export async function listWeekOrders(weekStart: string): Promise<{ orders: WeekOrderView[]; closed: boolean }> {
  const w = await pastWeek(weekStart, { forEdit: false });
  const { data, error } = await w.admin
    .from("orders")
    .select("*")
    .gte("created_at", w.window.from.toISOString())
    .lt("created_at", w.window.to.toISOString())
    .order("created_at", { ascending: true })
    .limit(3000);
  if (error) throw new Error(`orders: ${error.message}`);
  const orders = ((data ?? []) as Record<string, unknown>[]).map((o) => {
    const items = Array.isArray(o.items) ? (o.items as { title?: string; qty?: number; quantity?: number }[]) : [];
    return {
      id: String(o.id),
      created_at: String(o.created_at),
      name: String(o.customer_name ?? "") || "בלי שם",
      channel: orderChannel(o as unknown as OrderRow),
      status: String(o.status),
      payment_method: (o.payment_method as string | null) ?? null,
      total_amount: Number(o.total_amount) || 0,
      items: items
        .map((it) => `${it.title ?? "זר"}${Number(it.qty ?? it.quantity ?? 1) > 1 ? ` ×${Number(it.qty ?? it.quantity)}` : ""}`)
        .join(", "),
    };
  });
  return { orders, closed: w.closed };
}

const PAYMENT = z.enum(["bit", "cash", "paybox"]).nullable();

export const OrderEditSchema = z
  .object({
    total_amount: z.number({ invalid_type_error: "כתבו סכום במספרים" }).min(0, "הסכום לא יכול להיות שלילי").max(100_000, "הסכום גבוה מדי").optional(),
    payment_method: PAYMENT.optional(),
    /** true = cancel (not counted), false = count it again. */
    cancelled: z.boolean().optional(),
  })
  .refine((v) => v.total_amount !== undefined || v.payment_method !== undefined || v.cancelled !== undefined, { message: "אין מה לשמור" });

async function weekOrder(w: PastWeek, id: string): Promise<Record<string, unknown>> {
  const { data, error } = await w.admin.from("orders").select("id, created_at, status").eq("id", id).maybeSingle();
  if (error) throw new Error(`orders: ${error.message}`);
  const o = data as Record<string, unknown> | null;
  const t = o ? new Date(String(o.created_at)).getTime() : NaN;
  if (!o || !(t >= w.window.from.getTime() && t < w.window.to.getTime())) throw new WeekActionError("ההזמנה לא שייכת לשבוע הזה.");
  return o;
}

/** Amount, payment method, cancel / count again. The stock is never touched (the week is over). */
export async function editWeekOrder(weekStart: string, id: string, v: z.infer<typeof OrderEditSchema>): Promise<void> {
  const w = await pastWeek(weekStart, { forEdit: true });
  const o = await weekOrder(w, id);
  const patch: Record<string, unknown> = {};
  if (v.total_amount !== undefined) patch.total_amount = r2(v.total_amount);
  if (v.payment_method !== undefined) patch.payment_method = v.payment_method;
  if (v.cancelled === true) patch.status = "cancelled";
  if (v.cancelled === false && o.status === "cancelled") patch.status = w.closed ? "archived" : "completed";
  if (Object.keys(patch).length === 0) return;
  const { error } = await w.admin.from("orders").update(patch).eq("id", id);
  if (error) throw new Error(`orders: ${error.message}`);
}

export async function deleteWeekOrder(weekStart: string, id: string): Promise<void> {
  const w = await pastWeek(weekStart, { forEdit: true });
  await weekOrder(w, id);
  const { error } = await w.admin.from("orders").delete().eq("id", id);
  if (error) throw new Error(`orders: ${error.message}`);
}

export const SaleSchema = z.object({
  kind: z.enum(["website", "stall"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "בחרו יום"),
  amount: z.number({ invalid_type_error: "כתבו סכום במספרים" }).gt(0, "הסכום צריך להיות גדול מ-0").max(100_000, "הסכום גבוה מדי"),
  payment_method: PAYMENT,
  note: z.string().trim().max(200, "ההערה ארוכה מדי").optional(),
});

/** A sale that was never written down: counted in the week's income only (no bouquets, no stock). */
export async function addWeekSale(weekStart: string, v: z.infer<typeof SaleSchema>): Promise<void> {
  const w = await pastWeek(weekStart, { forEdit: true });
  if (v.date < weekStart || v.date > w.week.weekEnd) throw new WeekActionError("בחרו יום בתוך השבוע.");
  // Noon of that day is always inside the week's order window.
  const createdAt = israelTimeToDate(v.date, 12 * 60).toISOString();
  const stall = v.kind === "stall";
  const note = v.note?.trim();
  const { error } = await w.admin.from("orders").insert({
    customer_name: stall ? "לקוח דוכן" : "מכירה ידנית",
    customer_phone: "",
    delivery_address: null,
    items: [],
    total_amount: r2(v.amount),
    delivery_type: "pickup",
    fulfillment_type: "pickup",
    delivery_fee: 0,
    is_member: false,
    notes: `${stall ? "מכירה בדוכן" : "מכירה ידנית"} (נוספה בעריכת שבוע)${note ? ` - ${note}` : ""}`,
    status: w.closed ? "archived" : "completed",
    payment_method: v.payment_method,
    order_type: stall ? "stall" : "manual",
    inventory_deducted: false,
    created_at: createdAt,
  });
  if (error) throw new Error(`orders: ${error.message}`);
}

// ---------- Supplier lines ----------

export type WeekSupplierLine = {
  product_id: string;
  title: string;
  qty: number;
  free_qty: number;
  unit_cost: number | null;
  default_cost: number;
};

export async function listWeekSupplier(weekStart: string): Promise<{
  lines: WeekSupplierLine[];
  products: { id: string; title: string; cost_price: number }[];
  ordered: boolean;
}> {
  const w = await pastWeek(weekStart, { forEdit: false });
  const [products, lines, bw] = await Promise.all([
    loadProducts(w.admin),
    loadSupplierLines(w.admin, [weekStart]),
    w.admin.from("business_weeks").select("supplier_ordered_at").eq("week_start", weekStart).maybeSingle(),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const n = (v: unknown) => Number(v) || 0;
  return {
    lines: lines
      .map((l) => ({
        product_id: l.product_id,
        title: byId.get(l.product_id)?.title ?? "זר שנמחק",
        qty: n(l.received_qty ?? l.final_qty),
        free_qty: n(l.free_qty),
        unit_cost: l.unit_cost === null || l.unit_cost === undefined ? null : n(l.unit_cost),
        default_cost: n(byId.get(l.product_id)?.cost_price),
      }))
      .sort((a, b) => a.title.localeCompare(b.title, "he")),
    products: products.map((p) => ({ id: p.id, title: p.title, cost_price: n(p.cost_price) })),
    ordered: Boolean((bw.data as { supplier_ordered_at?: string | null } | null)?.supplier_ordered_at),
  };
}

export const SupplierLineSchema = z
  .object({
    product_id: z.string().uuid({ message: "בחרו זר" }),
    qty: z.number({ invalid_type_error: "כתבו כמות" }).int("כמות בשלמים").min(0).max(10_000),
    free_qty: z.number().int("כמות בשלמים").min(0).max(10_000),
    unit_cost: z.number().min(0).max(100_000).nullable(),
  })
  .refine((v) => v.free_qty <= v.qty, { message: "אי אפשר יותר זרים בחינם ממה שהגיע" });

/**
 * Sets a line of a past week's supplier order: how many came, how many were
 * free, and the price paid. The week's supplier cost is then counted from
 * the lines (the week is marked as ordered if it wasn't).
 */
export async function saveSupplierLine(weekStart: string, v: z.infer<typeof SupplierLineSchema>): Promise<void> {
  const w = await pastWeek(weekStart, { forEdit: true });
  const now = new Date().toISOString();
  const { data: existing, error: getErr } = await w.admin
    .from("supplier_order_lines")
    .select("product_id")
    .eq("week_start", weekStart)
    .eq("product_id", v.product_id)
    .maybeSingle();
  if (getErr) throw new Error(`supplier_order_lines: ${getErr.message}`);
  const patch = { received_qty: v.qty, free_qty: v.free_qty, unit_cost: v.unit_cost === null ? null : r2(v.unit_cost), updated_at: now };
  const res = existing
    ? await w.admin.from("supplier_order_lines").update(patch).eq("week_start", weekStart).eq("product_id", v.product_id)
    : await w.admin
        .from("supplier_order_lines")
        .insert({ week_start: weekStart, product_id: v.product_id, preorder_qty: 0, extra_qty: 0, final_qty: v.qty, ...patch });
  if (res.error) {
    if (/free_qty|received_qty|unit_cost/.test(res.error.message)) throw new WeekActionError("צריך להריץ את מיגרציות 046 ו-050 כדי לערוך את ההזמנה מהספק.");
    throw new Error(`supplier_order_lines: ${res.error.message}`);
  }
  await w.admin.from("business_weeks").update({ supplier_ordered_at: now }).eq("week_start", weekStart).is("supplier_ordered_at", null);
}

export async function deleteSupplierLine(weekStart: string, productId: string): Promise<void> {
  const w = await pastWeek(weekStart, { forEdit: true });
  const { error } = await w.admin.from("supplier_order_lines").delete().eq("week_start", weekStart).eq("product_id", productId);
  if (error) throw new Error(`supplier_order_lines: ${error.message}`);
}

// ---------- Budget ----------

export type WeekBudgetView = {
  amount: number | null;
  allocations: { employee_id: string; full_name: string; amount: number }[];
  /** Who can get part of the budget (anyone not an owner, active or paid that week). */
  employees: { id: string; full_name: string }[];
  closed: boolean;
};

export async function loadWeekBudget(weekStart: string): Promise<WeekBudgetView> {
  const w = await pastWeek(weekStart, { forEdit: false });
  const [budgetRes, allocRes, employees] = await Promise.all([
    w.admin.from("weekly_budgets").select("amount").eq("week_start", weekStart).maybeSingle(),
    w.admin.from("weekly_pay_allocations").select("employee_id, amount").eq("week_start", weekStart),
    loadEmployees(w.admin),
  ]);
  const names = new Map(employees.map((e) => [e.id, e.full_name]));
  const allocations = ((allocRes.error ? [] : allocRes.data ?? []) as { employee_id: string; amount: number | string }[]).map((a) => ({
    employee_id: String(a.employee_id),
    full_name: names.get(String(a.employee_id)) ?? "עובד שנמחק",
    amount: Number(a.amount) || 0,
  }));
  const allocated = new Set(allocations.map((a) => a.employee_id));
  return {
    amount: budgetRes.data ? Number((budgetRes.data as { amount: number | string }).amount) : null,
    allocations,
    employees: employees
      .filter((e) => {
        const roles = [e.role, ...(((e as { roles?: string[] | null }).roles ?? []) as string[])];
        return !roles.includes("owner") && ((e as { is_active?: boolean | null }).is_active !== false || allocated.has(e.id));
      })
      .map((e) => ({ id: e.id, full_name: e.full_name }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, "he")),
    closed: w.closed,
  };
}

export const BudgetEditSchema = z.object({
  amount: z.number({ invalid_type_error: "כתבו תקציב במספרים" }).min(0).max(1_000_000).nullable(),
  allocations: z
    .array(z.object({ employee_id: z.string().uuid(), amount: z.number().min(0).max(1_000_000) }))
    .max(200),
});

/** The budget and its split of a past week. A closed week's pay changes only after "חשב שכר מחדש". */
export async function saveWeekBudget(weekStart: string, v: z.infer<typeof BudgetEditSchema>, by: string): Promise<void> {
  const w = await pastWeek(weekStart, { forEdit: true });
  const rows = v.allocations.filter((a) => a.amount > 0);
  if (new Set(rows.map((r) => r.employee_id)).size !== rows.length) throw new WeekActionError("אותו עובד מופיע פעמיים.");
  const total = r2(rows.reduce((s, r) => s + r.amount, 0));
  if (rows.length > 0 && v.amount === null) throw new WeekActionError("קבעו תקציב לפני שמחלקים אותו.");
  if (v.amount !== null && total > r2(v.amount)) throw new WeekActionError(`חילקתם ${total} ₪ אבל התקציב הוא ${r2(v.amount)} ₪.`);
  const now = new Date().toISOString();

  if (v.amount === null) {
    const del = await w.admin.from("weekly_budgets").delete().eq("week_start", weekStart);
    if (del.error) throw new Error(`weekly_budgets: ${del.error.message}`);
  } else {
    const up = await w.admin
      .from("weekly_budgets")
      .upsert({ week_start: weekStart, amount: r2(v.amount), set_by: by, updated_at: now }, { onConflict: "week_start" });
    if (up.error) throw new Error(`weekly_budgets: ${up.error.message}`);
  }
  const clear = await w.admin.from("weekly_pay_allocations").delete().eq("week_start", weekStart);
  if (clear.error) throw new Error(`weekly_pay_allocations: ${clear.error.message}`);
  if (rows.length > 0) {
    const ins = await w.admin.from("weekly_pay_allocations").insert(
      rows.map((r) => ({ week_start: weekStart, employee_id: r.employee_id, amount: r2(r.amount), note: null, set_by: by, updated_at: now })),
    );
    if (ins.error) throw new Error(`weekly_pay_allocations: ${ins.error.message}`);
  }
}

// ---------- Pay again from the schedule ----------

/**
 * "חשב שכר מחדש מהסידור": a closed week's saved pay (payroll_weeks) is
 * computed again from its shifts, budget split and pay rates, replacing the
 * saved amounts (also ones changed by hand). One-off payments stay as they are.
 */
export async function recomputeWeekPay(weekStart: string): Promise<void> {
  const w = await pastWeek(weekStart, { forEdit: true });
  if (!w.closed) throw new WeekActionError("השבוע פתוח: השכר שלו כבר מחושב מהסידור.");
  const store = supabaseWeekCloseStore(w.admin);
  const data = await store.loadWeekData(weekStart, w.window);
  const shifts = data.shifts.filter((s) => s.work_date >= weekStart && s.work_date <= addDays(weekStart, 6));
  const lines = computePayroll(
    data.employees,
    shifts,
    deliveriesByEmployee(data.orders, w.window),
    undefined,
    data.budget,
    data.payContext,
    weekStart,
  );
  const snaps = payrollSnapshots(weekStart, lines);
  const del = await w.admin.from("payroll_weeks").delete().eq("week_start", weekStart);
  if (del.error) throw new Error(`payroll_weeks: ${del.error.message}`);
  if (snaps.length > 0) await store.upsertPayroll(snaps);
}

// ---------- Delete a week completely ----------

/** Everything that belongs to one business week, by table. */
const WEEK_PARTS: { key: string; label: string; table: string; by: "week_start" | "work_date" | "orders" | "expenses" }[] = [
  { key: "orders", label: "הזמנות ומכירות", table: "orders", by: "orders" },
  { key: "shifts", label: "משמרות", table: "shifts", by: "work_date" },
  { key: "payroll_weeks", label: "שכר שנשמר", table: "payroll_weeks", by: "week_start" },
  { key: "payroll_entries", label: "תשלומים נוספים", table: "payroll_entries", by: "week_start" },
  { key: "payroll_payments", label: "תשלומים לעובדים", table: "payroll_payments", by: "week_start" },
  { key: "payroll_exclusions", label: "סימוני ✗ בתשלומים", table: "payroll_exclusions", by: "week_start" },
  { key: "supplier_order_lines", label: "שורות בהזמנה מהספק", table: "supplier_order_lines", by: "week_start" },
  { key: "weekly_budgets", label: "תקציב", table: "weekly_budgets", by: "week_start" },
  { key: "weekly_pay_allocations", label: "חלוקת תקציב", table: "weekly_pay_allocations", by: "week_start" },
  { key: "expenses", label: "הוצאות חד-פעמיות", table: "expenses", by: "expenses" },
  { key: "week_assignments", label: "שיבוץ שליח", table: "week_assignments", by: "week_start" },
  { key: "stall_plan", label: "חלוקה לדוכנים", table: "stall_plan", by: "week_start" },
  { key: "stall_distributions", label: "העברות לדוכנים", table: "stall_distributions", by: "work_date" },
  { key: "stall_writeoffs", label: "זרים שנזרקו", table: "stall_writeoffs", by: "work_date" },
  { key: "stall_checklists", label: "צ׳קליסטים של דוכנים", table: "stall_checklists", by: "work_date" },
];

export type WeekDeletePreview = { parts: { key: string; label: string; count: number }[]; total: number };

const isMissingTable = (e: { code?: string; message?: string } | null) =>
  Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? "")));

/**
 * "מחיקה לגמרי": deletes everything of a past week (see WEEK_PARTS) and
 * leaves it out of the money pages. Fixed expenses, products, employees and
 * the live stock are not touched. With `dryRun` only counts what would go.
 */
export async function deleteWeekCompletely(weekStart: string, dryRun: boolean): Promise<WeekDeletePreview> {
  const w = await pastWeek(weekStart, { forEdit: true });
  const weekEnd = w.week.weekEnd;

  // Each part's rows of this week (a filter on a fresh select / delete builder).
  type Q = ReturnType<ReturnType<Admin["from"]>["select"]>;
  const scope = (q: Q, by: (typeof WEEK_PARTS)[number]["by"]): Q => {
    if (by === "week_start") return q.eq("week_start", weekStart);
    if (by === "work_date") return q.gte("work_date", weekStart).lte("work_date", weekEnd);
    if (by === "orders") return q.gte("created_at", w.window.from.toISOString()).lt("created_at", w.window.to.toISOString());
    return q.neq("expense_type", "recurring").gte("expense_date", weekStart).lte("expense_date", weekEnd);
  };

  const parts: WeekDeletePreview["parts"] = [];
  for (const p of WEEK_PARTS) {
    const { count, error } = await scope(w.admin.from(p.table).select("*", { count: "exact", head: true }), p.by);
    if (error && !isMissingTable(error)) throw new Error(`${p.table}: ${error.message}`);
    parts.push({ key: p.key, label: p.label, count: error ? 0 : count ?? 0 });
  }
  const preview = { parts: parts.filter((p) => p.count > 0), total: parts.reduce((s, p) => s + p.count, 0) };
  if (dryRun) return preview;

  for (const p of WEEK_PARTS) {
    if (!parts.find((x) => x.key === p.key)?.count) continue;
    const del = w.admin.from(p.table).delete() as unknown as Q;
    const { error } = await scope(del, p.by);
    if (error && !isMissingTable(error)) throw new WeekActionError(`המחיקה נעצרה באמצע (${p.label}). נסו שוב.`);
  }

  // The week stays as a closed, removed row: the automatic close never touches it again.
  const { data: bw } = await w.admin.from("business_weeks").select("archive_id").eq("week_start", weekStart).maybeSingle();
  const archiveId = (bw as { archive_id?: string | null } | null)?.archive_id;
  const now = new Date().toISOString();
  const base = { closed_at: now, close_started_at: null, archive_id: null, supplier_ordered_at: null };
  const attempts: Record<string, unknown>[] = [
    { ...base, reopened_at: null, removed_at: now, revenue_adjust: 0, supplier_adjust: 0, expenses_adjust: 0, adjust_note: null },
    { ...base, reopened_at: null, removed_at: now },
    base,
  ];
  for (const patch of attempts) {
    const { error } = await w.admin.from("business_weeks").update(patch).eq("week_start", weekStart);
    if (!error) break;
  }
  if (archiveId) await w.admin.from("weekly_archives").delete().eq("id", archiveId);
  return preview;
}
