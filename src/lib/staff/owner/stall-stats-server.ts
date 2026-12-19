import "server-only";
// Loads what the owner's "דוכנים" page needs (docs/stock-plan.md §5.8) and
// builds it with stall-stats.ts. Same sources as the money pages and the
// weekly summary, over the period the owner picked.

import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { exclusionKey } from "@/lib/staff/owner/payments";
import { buildMoneyReport, moneyWeekList } from "@/lib/staff/owner/money";
import { weekWindow } from "@/lib/staff/owner/week-math";
import { fridayOfWeek } from "@/lib/staff/order-week";
import { addDays, businessWeekOf, currentBusinessWeek } from "@/lib/staff/week";
import {
  isMissingTableError,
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
import { defaultSummaryWeek } from "./week-summary-server";
import { buildStallStats, type StallStats, type StallStatsWeek } from "./stall-stats";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * `back` (owner, 2026-12-20): one Friday picked by how far back it is, 0 = this
 * week's. Without it, `weeks` Fridays up to the last one that happened.
 */
export async function loadStallStats(admin: Admin, weeks: number, now: Date = new Date(), back: number | null = null): Promise<StallStats> {
  const settings = await getServerSettings();
  const latest =
    back === null ? defaultSummaryWeek(settings, now) : businessWeekOf(addDays(currentBusinessWeek(settings, now).weekStart, -7 * back), settings, now);
  const list = moneyWeekList(latest, settings, weeks, now);
  const oldest = list[list.length - 1];
  const starts = list.map((w) => w.weekStart);
  const fridays = list.map((w) => fridayOfWeek(w.weekStart));

  const [orders, products, expenses, employees, shifts, snapshots, businessWeeks, supplierLines, budgets, ctx, stalls] = await Promise.all([
    loadOrders(admin, weekWindow(oldest, settings).from, weekWindow(latest, settings).to),
    loadProducts(admin),
    loadExpenses(admin),
    loadEmployees(admin),
    loadShifts(admin, oldest.weekStart, latest.weekEnd),
    loadPayrollWeeks(admin, starts),
    loadBusinessWeeks(admin, starts),
    loadSupplierLines(admin, starts),
    loadBudgets(admin, starts),
    loadPayContext(admin),
    loadStalls(admin),
  ]);
  const [exRes, closingsRes, dropsRes, transfersRes] = await Promise.all([
    admin.from("payroll_exclusions").select("week_start, employee_id, part").in("week_start", starts),
    admin.from("stall_closings").select("stall_id, work_date, lines").in("work_date", fridays),
    admin.from("stall_distributions").select("stall_id, work_date, qty").in("work_date", fridays),
    admin.from("stall_transfers").select("from_stall_id, to_stall_id, work_date, qty").in("work_date", fridays),
  ]);
  if (closingsRes.error && !isMissingTableError(closingsRes.error)) throw new Error(`stall_closings: ${closingsRes.error.message}`);
  const exclusions = new Set(
    ((exRes.error ? [] : exRes.data ?? []) as { week_start: string; employee_id: string; part: string }[]).map((x) =>
      exclusionKey(String(x.week_start).slice(0, 10), String(x.employee_id), String(x.part)),
    ),
  );
  const report = buildMoneyReport({
    current: latest,
    settings,
    now,
    weeks,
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

  // What each stall had on each Friday: what the driver dropped there plus transfers in, minus out
  // (owner, 2026-12-20: it showed "—" when nobody saved the Friday closing). A saved closing fills in otherwise.
  const hadBy = new Map<string, Record<string, number>>();
  const addHad = (day: string, stallId: string, n: number) => {
    const m = hadBy.get(day) ?? {};
    m[stallId] = (m[stallId] ?? 0) + n;
    hadBy.set(day, m);
  };
  for (const r of (dropsRes.error ? [] : dropsRes.data ?? []) as { stall_id: string; work_date: string; qty: number }[]) {
    addHad(String(r.work_date).slice(0, 10), String(r.stall_id), Number(r.qty) || 0);
  }
  const dropped = new Set(Array.from(hadBy.entries()).flatMap(([day, m]) => Object.keys(m).map((id) => `${day}|${id}`)));
  for (const t of (transfersRes.error ? [] : transfersRes.data ?? []) as { from_stall_id: string; to_stall_id: string; work_date: string; qty: number }[]) {
    const day = String(t.work_date).slice(0, 10);
    addHad(day, String(t.to_stall_id), Number(t.qty) || 0);
    addHad(day, String(t.from_stall_id), -(Number(t.qty) || 0));
  }
  for (const c of (closingsRes.error ? [] : closingsRes.data ?? []) as { stall_id: string; work_date: string; lines: unknown }[]) {
    const lines = Array.isArray(c.lines) ? (c.lines as { dropped?: number; transfers_in?: number; transfers_out?: number }[]) : [];
    const had = lines.reduce((n, l) => n + (Number(l.dropped) || 0) + (Number(l.transfers_in) || 0) - (Number(l.transfers_out) || 0), 0);
    const day = String(c.work_date).slice(0, 10);
    if (dropped.has(`${day}|${String(c.stall_id)}`)) continue;
    const m = hadBy.get(day) ?? {};
    m[String(c.stall_id)] = had;
    hadBy.set(day, m);
  }

  const statWeeks: StallStatsWeek[] = list
    .map((w) => {
      const r = report.find((x) => x.weekStart === w.weekStart);
      if (!r || r.removed) return null;
      const friday = fridayOfWeek(w.weekStart);
      return {
        weekStart: w.weekStart,
        friday,
        payrollLines: r.payrollLines,
        shifts: shifts.filter((s) => s.work_date >= w.weekStart && s.work_date <= w.weekEnd),
        had: hadBy.get(friday) ?? {},
      };
    })
    .filter((w): w is StallStatsWeek => w !== null);

  return { ...buildStallStats({ weeks: statWeeks, orders, products, stalls }), asked: back === null ? weeks : -1 - back };
}
