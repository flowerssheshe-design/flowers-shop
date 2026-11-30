import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { isOwnerEmployee } from "@/lib/staff/payroll";
import { addDays } from "@/lib/staff/week";
import { loadPayrollEmployees } from "@/app/api/staff/payroll/shared";
import { weekAdjust, type WeekAdjust } from "./money";
import { WeekActionError } from "./week-close";
import { isMissingColumnError, runCloseWeekByHand } from "./week-close-store";
import { loadWeekMoney } from "./week-edit-parts";
import { BUDGET_REMAINDER_ROLE, isNonEmployeeLine } from "./week-math";

// The week edit window on the money page ("ערוך"): each person's saved pay,
// the week's one-off payments, and manual corrections (migration 052).

type Admin = ReturnType<typeof createAdminClient>;

export type WeekEditData = {
  weekStart: string;
  weekEnd: string;
  closed: boolean;
  /**
   * Each person's pay for the week, without one-off payments (those are listed
   * apart). A closed week: what was saved at the close. An open week: computed
   * from the schedule now; saving a change closes the week first.
   */
  pay: { employee_id: string; full_name: string; amount: number; hours: number; shifts: number }[];
  /** Budget not split yet (a pay cost of the week), and what was split. */
  budget: { amount: number | null; allocated: number; left: number };
  /** One-off payments of the week (also to someone without an account). */
  entries: { id: string; name: string; noAccount: boolean; description: string; amount: number }[];
  adjust: WeekAdjust;
  /** False before migration 052: corrections can't be saved. */
  adjustReady: boolean;
  /** Who can get a one-off payment. */
  employees: { id: string; full_name: string }[];
};

const n = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

export async function loadWeekEdit(admin: Admin, weekStart: string): Promise<WeekEditData> {
  const bwCols = "week_start, closed_at, revenue_adjust, supplier_adjust, expenses_adjust, adjust_note";
  let bw = await admin.from("business_weeks").select(bwCols).eq("week_start", weekStart).maybeSingle();
  let adjustReady = true;
  if (bw.error && isMissingColumnError(bw.error)) {
    adjustReady = false;
    bw = (await admin.from("business_weeks").select("week_start, closed_at").eq("week_start", weekStart).maybeSingle()) as typeof bw;
  }
  if (bw.error) throw new Error(`business_weeks: ${bw.error.message}`);
  if (!bw.data) throw new WeekActionError("השבוע לא נמצא.");
  const row = bw.data as Record<string, unknown>;
  const closed = Boolean(row.closed_at);

  const entryRun = (cols: string) =>
    admin.from("payroll_entries").select(cols).eq("week_start", weekStart).order("created_at", { ascending: true });
  let entriesRes = await entryRun("id, employee_id, payee_name, description, amount");
  if (entriesRes.error && /payee_name/.test(entriesRes.error.message ?? "")) entriesRes = await entryRun("id, employee_id, description, amount");

  const [people, snaps] = await Promise.all([
    loadPayrollEmployees(admin),
    admin.from("payroll_weeks").select("employee_id, hours, shifts_count, amount").eq("week_start", weekStart),
  ]);
  if (snaps.error) throw new Error(`payroll_weeks: ${snaps.error.message}`);
  const names = new Map(people.map((p) => [p.id, p.full_name]));

  // The same pay lines the money page counts (exclusions and all), less one-off payments.
  const lines = (await loadWeekMoney(weekStart, { keepLines: true })).payrollLines;
  const snapRows = new Map(
    ((snaps.data ?? []) as { employee_id: string; hours: unknown; shifts_count: unknown }[]).map((s) => [String(s.employee_id), s]),
  );
  const pay = lines
    .filter((l) => !isNonEmployeeLine(l) && l.employee_id)
    .map((l) => {
      const snap = snapRows.get(l.employee_id);
      return {
        employee_id: l.employee_id,
        full_name: l.full_name,
        amount: Math.round((n(l.amount) - n(l.fromEntries)) * 100) / 100,
        hours: snap ? n(snap.hours) : n(l.hours),
        shifts: snap ? n(snap.shifts_count) : n(l.shifts),
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "he"));
  const left = n(lines.find((l) => l.role === BUDGET_REMAINDER_ROLE)?.amount);
  const [budgetRes, allocRes] = await Promise.all([
    admin.from("weekly_budgets").select("amount").eq("week_start", weekStart).maybeSingle(),
    admin.from("weekly_pay_allocations").select("amount").eq("week_start", weekStart),
  ]);
  const allocated = ((allocRes.error ? [] : allocRes.data ?? []) as { amount: unknown }[]).reduce((s, a) => s + n(a.amount), 0);
  const budget = {
    amount: budgetRes.data ? n((budgetRes.data as { amount: unknown }).amount) : null,
    allocated: Math.round(allocated * 100) / 100,
    left,
  };

  const entries = (entriesRes.error ? [] : ((entriesRes.data ?? []) as unknown as Record<string, unknown>[])).map((e) => {
    const employeeId = (e.employee_id as string | null) ?? null;
    const payee = String(e.payee_name ?? "").trim();
    return {
      id: String(e.id),
      name: employeeId ? names.get(employeeId) ?? "עובד שנמחק" : payee || "בלי עובד",
      noAccount: !employeeId,
      description: String(e.description ?? ""),
      amount: n(e.amount),
    };
  });

  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    closed,
    pay,
    budget,
    entries,
    adjust: weekAdjust(row as Parameters<typeof weekAdjust>[0]) ?? { revenue: 0, supplier: 0, expenses: 0, note: null },
    adjustReady,
    employees: people
      .filter((p) => p.is_active !== false && !p.deleted_at && !isOwnerEmployee(p))
      .map((p) => ({ id: p.id, full_name: p.full_name }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, "he")),
  };
}

const signed = z.number({ invalid_type_error: "כתבו סכום במספרים" }).min(-1_000_000, "הסכום גבוה מדי").max(1_000_000, "הסכום גבוה מדי");

export const WeekEditSchema = z.object({
  pay: z
    .array(
      z.object({
        employee_id: z.string().uuid(),
        amount: z.number({ invalid_type_error: "כתבו שכר במספרים" }).min(0, "שכר לא יכול להיות שלילי").max(100000, "השכר גבוה מדי"),
      }),
    )
    .max(200)
    .optional(),
  /** The budget not split yet: the budget becomes what was split + this. */
  budget_left: z.number({ invalid_type_error: "כתבו סכום במספרים" }).min(0, "לא יכול להיות שלילי").max(1_000_000).optional(),
  adjust: z
    .object({
      revenue: signed,
      supplier: signed,
      expenses: signed,
      note: z.string().trim().max(300, "ההערה ארוכה מדי").nullable(),
    })
    .optional(),
});

export async function saveWeekEdit(admin: Admin, weekStart: string, body: z.infer<typeof WeekEditSchema>): Promise<void> {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  if (body.budget_left !== undefined) {
    const alloc = await admin.from("weekly_pay_allocations").select("amount").eq("week_start", weekStart);
    const allocated = ((alloc.error ? [] : alloc.data ?? []) as { amount: unknown }[]).reduce((s, a) => s + n(a.amount), 0);
    const up = await admin
      .from("weekly_budgets")
      .upsert({ week_start: weekStart, amount: r2(allocated + body.budget_left), updated_at: new Date().toISOString() }, { onConflict: "week_start" });
    if (up.error) throw new Error(`weekly_budgets: ${up.error.message}`);
  }
  if (body.pay && body.pay.length > 0) {
    const { data: bw, error } = await admin.from("business_weeks").select("closed_at").eq("week_start", weekStart).maybeSingle();
    if (error) throw new Error(`business_weeks: ${error.message}`);
    // An open past week is closed first (its pay saved from the schedule), then the amounts set by hand win.
    if (!(bw as { closed_at?: string | null } | null)?.closed_at) await runCloseWeekByHand(weekStart);
    const up = await admin.from("payroll_weeks").upsert(
      body.pay.map((p) => ({ week_start: weekStart, employee_id: p.employee_id, amount: r2(p.amount) })),
      { onConflict: "week_start,employee_id" },
    );
    if (up.error) throw new Error(`payroll_weeks: ${up.error.message}`);
    // A ✗ mark would take part of the amount off again: the amount set here is the pay.
    await admin
      .from("payroll_exclusions")
      .delete()
      .eq("week_start", weekStart)
      .in("employee_id", body.pay.map((p) => p.employee_id));
  }
  if (body.adjust) {
    const a = body.adjust;
    const upd = await admin
      .from("business_weeks")
      .update({
        revenue_adjust: r2(a.revenue),
        supplier_adjust: r2(a.supplier),
        expenses_adjust: r2(a.expenses),
        adjust_note: a.note?.trim() || null,
      })
      .eq("week_start", weekStart);
    if (upd.error) {
      if (isMissingColumnError(upd.error)) throw new WeekActionError("כדי לשמור תיקונים לשבוע צריך להריץ את מיגרציה 052.");
      throw new Error(`business_weeks: ${upd.error.message}`);
    }
  }
}
