import { NextResponse } from "next/server";
import { applyPayExclusions, exclusionKey } from "@/lib/staff/owner/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { getStoreModeInfo } from "@/lib/storeMode";
import { currentBusinessWeek } from "@/lib/staff/week";
import { buildDashboard, weekWindow, type DashboardInput } from "@/lib/staff/owner/week-math";
import { runWeekClose } from "@/lib/staff/owner/week-close-store";
import { autoMarkSupplierOrderIfDue } from "@/lib/staff/owner/supplier-server";
import {
  ensureBusinessWeek,
  loadBudgets,
  carryBudgetForward,
  loadBusinessWeeks,
  loadEmployees,
  loadExpenses,
  loadOrders,
  loadPayContext,
  loadProducts,
  loadShifts,
  loadStallStock,
  loadStalls,
  loadSupplierLines,
} from "@/lib/staff/owner/data";
import { notConfigured, serverError } from "@/lib/staff/owner/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The live dashboard of the current business week ("השבוע עכשיו"). */
export async function GET() {
  const guard = await requireStaff("dashboard");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;

  const now = new Date();

  try {
    const admin = createAdminClient();
    // Each database trip is a few hundred ms, so everything that does not wait
    // on something else goes out together, in two rounds instead of a dozen.
    const settings = await getServerSettings();
    const week = currentBusinessWeek(settings, now);
    const win = weekWindow(week, settings);

    // Close any past week that is still open (idempotent, never blocks the page).
    const housekeeping = Promise.all([
      runWeekClose(now).catch((e) => {
        console.error("[staff/dashboard] week close failed:", e);
        return null;
      }),
      autoMarkSupplierOrderIfDue(admin, now),
    ]);
    const loadWeekData = () =>
      Promise.all([
        loadOrders(admin, win.from, win.to),
        loadProducts(admin),
        loadExpenses(admin),
        loadEmployees(admin),
        loadShifts(admin, week.weekStart, week.weekEnd),
        loadStalls(admin),
        loadStallStock(admin),
        loadPayContext(admin),
        // ✗ pay parts from the payments page (migration 047; none before it).
        admin.from("payroll_exclusions").select("week_start, employee_id, part").eq("week_start", week.weekStart),
      ]);
    const [[closeRes], , , firstLoad] = await Promise.all([
      housekeeping,
      ensureBusinessWeek(admin, week.weekStart, week.supplierOrderAt),
      carryBudgetForward(admin, week.weekStart),
      loadWeekData(),
    ]);
    const weekClose = closeRes
      ? { closed: closeRes.closed, errors: closeRes.errors.length }
      : { closed: [] as string[], errors: 1 };
    if (closeRes?.errors.length) console.error("[staff/dashboard] week close errors:", closeRes.errors);
    // A week was just closed (once a week): read again what the close changed.
    const [orders, products, expenses, employees, shifts, stalls, stallStock, ctx, exRes] =
      weekClose.closed.length > 0 ? await loadWeekData() : firstLoad;

    // What the supplier order, the new week's row and the budget carry may have just written.
    const [modeInfo, lines, bw, budgets] = await Promise.all([
      getStoreModeInfo(now),
      loadSupplierLines(admin, [week.weekStart]),
      loadBusinessWeeks(admin, [week.weekStart]),
      loadBudgets(admin, [week.weekStart]),
    ]);
    const exclusions = new Set(
      ((exRes.error ? [] : exRes.data ?? []) as { week_start: string; employee_id: string; part: string }[]).map((x) =>
        exclusionKey(String(x.week_start).slice(0, 10), String(x.employee_id), String(x.part)),
      ),
    );

    // ctx (pay history + one-off pay entries) goes to every payroll calculation.
    const dashboardInput: DashboardInput = {
      week: modeInfo.week,
      settings,
      now,
      orders,
      products,
      expenses,
      employees,
      shifts,
      stalls,
      stallStock,
      supplierLines: lines,
      supplierOrderedAt: bw[0]?.supplier_ordered_at ?? null,
      budget: budgets.get(week.weekStart),
      payContext: ctx,
      adjustPayroll: (lines) => applyPayExclusions(lines, week.weekStart, exclusions, ctx.entries),
    };
    const dashboard = buildDashboard(dashboardInput);

    return NextResponse.json({
      dashboard,
      storeMode: { mode: modeInfo.mode, setting: modeInfo.setting },
      weekClose,
      generatedAt: now.toISOString(),
    });
  } catch (e) {
    return serverError("dashboard", e);
  }
}
