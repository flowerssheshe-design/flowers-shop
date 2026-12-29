import "server-only";
// Loads what the owner's weekly summary needs (docs/stock-plan.md §5.7) and
// builds it with week-summary.ts. Works before migrations 055 / 058 / 059:
// what isn't there yet is simply left out.

import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { exclusionKey } from "@/lib/staff/owner/payments";
import { buildMoneyReport, moneyWeekList } from "@/lib/staff/owner/money";
import { inWindow, isCounted, orderChannel, weekWindow, type OrderRow } from "@/lib/staff/owner/week-math";
import { addDays, businessWeekOf, currentBusinessWeek, israelDate, type BusinessWeek } from "@/lib/staff/week";
import { fridayOfWeek, ordersHaveFriday } from "@/lib/staff/order-week";
import { isMissingTableError } from "@/lib/staff/owner/data";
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
  loadStalls,
  loadSupplierLines,
} from "@/lib/staff/owner/data";
import { buildWeekSummary, type SummaryClosing, type SummaryStallSale, type WeekSummary } from "./week-summary";

type Admin = ReturnType<typeof createAdminClient>;

export const NEED_059 = "צריך להריץ את מיגרציה 059 כדי לשמור את אישור השבוע.";

/** How many weeks before this one the trends and "regular customers" look at. */
const BACK = 4;

/**
 * The week the summary shows by default: the current week once its Friday
 * came (Friday evening, Saturday night), otherwise the week before.
 */
export function defaultSummaryWeek(settings: Parameters<typeof currentBusinessWeek>[0], now: Date): BusinessWeek {
  const current = currentBusinessWeek(settings, now);
  if (israelDate(now) >= fridayOfWeek(current.weekStart)) return current;
  return businessWeekOf(addDays(current.weekStart, -7), settings, now);
}

export type SummaryResponse = {
  summary: WeekSummary;
  weekEnd: string;
  approvedAt: string | null;
  approvedBy: string | null;
  /** The newest week the summary can show (no going past it). */
  latestWeek: string;
  /** What the profit is made of. */
  money: { sales: number; flowers: number; pay: number; expenses: number; net: number };
  /** Website orders of the week, and how many reached the customer. */
  web: { total: number; done: number };
};

export async function loadWeekSummary(admin: Admin, param: string | null, now: Date = new Date()): Promise<SummaryResponse> {
  const settings = await getServerSettings();
  const latest = defaultSummaryWeek(settings, now);
  const asked = param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? businessWeekOf(param, settings, now) : latest;
  const week = asked.weekStart > latest.weekStart ? latest : asked;
  const friday = fridayOfWeek(week.weekStart);

  const list = moneyWeekList(week, settings, BACK + 1, now);
  const oldest = list[list.length - 1];
  const starts = list.map((w) => w.weekStart);
  const win = weekWindow(week, settings);

  const [orders, products, expenses, employees, shifts, snapshots, businessWeeks, supplierLines, budgets, ctx, stalls] = await Promise.all([
    loadOrders(admin, weekWindow(oldest, settings).from, win.to),
    loadProducts(admin),
    loadExpenses(admin),
    loadEmployees(admin),
    loadShifts(admin, oldest.weekStart, week.weekEnd),
    loadPayrollWeeks(admin, starts),
    loadBusinessWeeks(admin, starts),
    loadSupplierLines(admin, starts),
    loadBudgets(admin, starts),
    loadPayContext(admin),
    loadStalls(admin),
  ]);
  const exRes = await admin.from("payroll_exclusions").select("week_start, employee_id, part").in("week_start", starts);
  const exclusions = new Set(
    ((exRes.error ? [] : exRes.data ?? []) as { week_start: string; employee_id: string; part: string }[]).map((x) =>
      exclusionKey(String(x.week_start).slice(0, 10), String(x.employee_id), String(x.part)),
    ),
  );
  const report = buildMoneyReport({
    current: week,
    settings,
    now,
    weeks: BACK + 1,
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
  const finance = report.find((w) => w.weekStart === week.weekStart)?.finance;
  if (!finance) throw new Error("week summary: no finance for the week");
  // Weeks left out of the money pages ("מחק מהכסף") don't count in the averages.
  const previous = report.filter((w) => w.weekStart !== week.weekStart && !w.removed).map((w) => w.finance);

  const weekOrders = orders.filter((o) => inWindow(o.created_at, win));
  const historyWeeks: OrderRow[][] = list
    .slice(1)
    .map((w) => {
      const ww = weekWindow(w, settings);
      return orders.filter((o) => inWindow(o.created_at, ww));
    });

  const [salesRes, closingsRes, approval, ahead] = await Promise.all([
    admin
      .from("orders")
      .select("created_at, stall_id, items, total_amount, status, sold_by")
      .eq("order_type", "stall")
      .gte("created_at", win.from.toISOString())
      .lt("created_at", win.to.toISOString())
      .limit(5000),
    admin.from("stall_closings").select("stall_id, lines, gap_note, cash_expected, cash_counted").eq("work_date", friday),
    admin.from("business_weeks").select("*").eq("week_start", week.weekStart).maybeSingle(),
    loadAhead(admin, friday),
  ]);
  if (salesRes.error) throw new Error(`stall sales: ${salesRes.error.message}`);
  if (closingsRes.error && !isMissingTableError(closingsRes.error)) throw new Error(`stall_closings: ${closingsRes.error.message}`);
  const bw = (approval.data ?? {}) as { summary_approved_at?: string | null; summary_approved_by?: string | null };

  const names = new Map(employees.map((e) => [String(e.id), String(e.full_name)]));
  const web = weekOrders.filter((o) => isCounted(o) && orderChannel(o) !== "stall");
  const summary = buildWeekSummary({
    weekStart: week.weekStart,
    friday,
    finance,
    previous,
    orders: weekOrders,
    historyWeeks,
    stallSales: (salesRes.data ?? []) as SummaryStallSale[],
    products,
    stalls,
    shifts: shifts.filter((s) => s.work_date >= week.weekStart && s.work_date <= week.weekEnd),
    closings: (closingsRes.error ? [] : closingsRes.data ?? []).map((c) => ({
      stall_id: String(c.stall_id),
      lines: Array.isArray(c.lines) ? (c.lines as SummaryClosing["lines"]) : [],
      gap_note: (c.gap_note as string | null) ?? null,
      cashGap: c.cash_counted === null || c.cash_expected === null ? null : Number(c.cash_counted) - Number(c.cash_expected),
    })),
    supplierLines: supplierLines.filter((l) => l.week_start === week.weekStart),
    ahead,
    names,
  });
  return {
    summary,
    weekEnd: week.weekEnd,
    approvedAt: bw.summary_approved_at ?? null,
    approvedBy: bw.summary_approved_by ? names.get(String(bw.summary_approved_by)) ?? null : null,
    latestWeek: latest.weekStart,
    money: { sales: finance.revenue.total, flowers: finance.supplierCost, pay: finance.payroll, expenses: finance.expenses.total, net: finance.netProfit },
    web: { total: web.length, done: web.filter((o) => o.status === "completed").length },
  };
}

/** Orders already in for a Friday after this one (migration 058; none before it). */
async function loadAhead(admin: Admin, friday: string): Promise<{ for_friday: string; items: unknown; status: string }[]> {
  if (!(await ordersHaveFriday(admin))) return [];
  const { data, error } = await admin
    .from("orders")
    .select("for_friday, items, status")
    .gt("for_friday", friday)
    .neq("status", "cancelled")
    .limit(2000);
  if (error) {
    console.error("week summary ahead:", error);
    return [];
  }
  return (data ?? []).map((o) => ({ for_friday: String(o.for_friday), items: o.items, status: String(o.status) }));
}

/** "אישור השבוע": saved on the business week (migration 059). */
export async function approveWeekSummary(admin: Admin, weekStart: string, employeeId: string, now: Date = new Date()): Promise<"ok" | "missing"> {
  const { error } = await admin
    .from("business_weeks")
    .update({ summary_approved_at: now.toISOString(), summary_approved_by: employeeId })
    .eq("week_start", weekStart);
  if (error) {
    if (/summary_approved/.test(error.message ?? "")) return "missing";
    throw new Error(`approve week: ${error.message}`);
  }
  return "ok";
}
