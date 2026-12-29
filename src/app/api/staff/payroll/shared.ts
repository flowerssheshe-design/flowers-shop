import "server-only";
import { z } from "zod";
import type { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import { HISTORY_SEED_WEEK } from "@/lib/staff/pay-context";
import { isMissingTableError } from "@/lib/staff/owner/data";
import { PAY_DEFAULTS_KEY, WEEK_PAY_KEY, joinPayDefaults, type PayDefaults } from "@/lib/staff/pay-defaults";

const NOT_READY = "טבלת היסטוריית השכר עוד לא קיימת. צריך להריץ את מיגרציה 039.";
const NEED_060 = "צריך להריץ את מיגרציה 060 כדי לשמור תשלום לכל הזמנה.";
export const NEED_062 = "צריך להריץ את מיגרציה 062 כדי לשמור שכר נפרד למקפל.";

// Helpers shared by the pay page API routes (/api/staff/payroll/**).

type Admin = ReturnType<typeof createAdminClient>;

export type PayrollEmployeeRow = {
  id: string;
  full_name: string;
  role: string;
  roles?: string[] | null;
  work_types?: string[] | null;
  is_active?: boolean | null;
  deleted_at?: string | null;
  pay_type: string | null;
  pay_rate: number | string | null;
  responsibility_pay?: number | string | null;
  order_pay?: number | string | null;
  fold_pay_type?: string | null;
  fold_pay_rate?: number | string | null;
};

/** Newer columns (037 roles/deleted_at, 038 responsibility_pay) are dropped when missing. */
const SELECTS = [
  "id, full_name, role, roles, work_types, is_active, deleted_at, pay_type, pay_rate, responsibility_pay, order_pay, fold_pay_type, fold_pay_rate",
  "id, full_name, role, roles, work_types, is_active, deleted_at, pay_type, pay_rate, responsibility_pay, order_pay",
  "id, full_name, role, roles, work_types, is_active, deleted_at, pay_type, pay_rate, responsibility_pay",
  "id, full_name, role, roles, work_types, is_active, deleted_at, pay_type, pay_rate",
  "id, full_name, role, work_types, is_active, pay_type, pay_rate",
];

export async function loadPayrollEmployees(admin: Admin, id?: string): Promise<PayrollEmployeeRow[]> {
  let lastError: { message?: string } | null = null;
  for (const columns of SELECTS) {
    let q = admin.from("employees").select(columns);
    if (id) q = q.eq("id", id);
    const { data, error } = await q;
    if (!error) return (data ?? []) as unknown as PayrollEmployeeRow[];
    lastError = error;
  }
  throw new Error(`employees: ${lastError?.message ?? "unknown error"}`);
}

const money = (msg: string) =>
  z.number({ invalid_type_error: msg }).min(0, "הסכום לא יכול להיות שלילי").max(100000, "הסכום גבוה מדי");

export const RateSchema = z
  .object({
    employee_id: z.string().uuid({ message: "בחרו עובד" }),
    pay_type: z.enum(["hourly", "per_shift"]).nullable(),
    pay_rate: money("כתבו תעריף במספרים").nullable(),
    responsibility_pay: money("כתבו סכום במספרים").nullable(),
    /** Per website order (customer manager). Omitted by older screens. */
    order_pay: money("כתבו סכום במספרים").nullable().optional(),
    /** Folding's own rate (migration 062). Omitted by older screens. */
    fold_pay_type: z.enum(["hourly", "per_shift"]).nullable().optional(),
    fold_pay_rate: money("כתבו תעריף במספרים").nullable().optional(),
  })
  .refine((v) => v.pay_type === null || v.pay_rate !== null, {
    message: "כתבו תעריף לאיסוף מהספק, או בחרו ״בלי תעריף״.",
  });

export const EntrySchema = z
  .object({
  /** An employee, or null with `payee_name` for someone without an account. */
  employee_id: z.string().uuid({ message: "בחרו עובד" }).nullable().optional(),
  payee_name: z.string().trim().max(80, "השם ארוך מדי").nullable().optional(),
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "בחרו שבוע"),
  amount: z
    .number({ invalid_type_error: "כתבו סכום במספרים" })
    .gt(0, "הסכום צריך להיות גדול מ-0")
    .max(100000, "הסכום גבוה מדי"),
  description: z.string().trim().min(2, "כתבו על מה התשלום (לפחות 2 תווים)").max(200, "התיאור ארוך מדי"),
  })
  .refine((v) => Boolean(v.employee_id) || (v.payee_name ?? "").length >= 2, {
    message: "בחרו עובד, או כתבו שם (לפחות 2 תווים).",
  });

/**
 * Writes an employee's pay from this business week on (a history row, and the
 * employee's own columns for older screens). Shared by the pay page and the
 * pay-by-job defaults.
 */
export async function writePay(
  admin: Admin,
  target: PayrollEmployeeRow,
  next: {
    pay_type: string | null;
    pay_rate: number | null;
    responsibility_pay: number | null;
    order_pay?: number | null;
    fold_pay_type?: string | null;
    fold_pay_rate?: number | null;
  },
  byId: string,
  needsOrderPay: boolean,
): Promise<{ ok: true; week: string } | { ok: false; status: number; error: string }> {
  // Before migration 062 there are no fold columns: without a fold rate to save, they are left out.
  if (!(await hasFoldColumns(admin))) {
    if (next.fold_pay_rate !== null && next.fold_pay_rate !== undefined) return { ok: false, status: 409, error: NEED_062 };
    const { fold_pay_type: _t, fold_pay_rate: _r, ...rest } = next;
    next = rest;
  }
  const base = { pay_type: next.pay_type, pay_rate: next.pay_rate, responsibility_pay: next.responsibility_pay };
    const settings = await getServerSettings();
    const week = currentBusinessWeek(settings).weekStart;

    // First change for someone without history (e.g. added after migration
    // 039 by an old screen): keep their old pay for the weeks before.
    const existing = await admin.from("employee_pay_history").select("effective_week").eq("employee_id", target.id).limit(1);
    if (existing.error) {
      if (isMissingTableError(existing.error)) return { ok: false, status: 409, error: NOT_READY };
      return { ok: false, status: 500, error: existing.error.message };
    }
    const oldType = target.pay_type === "hourly" || target.pay_type === "per_shift" ? target.pay_type : null;
    const oldRate = target.pay_rate === null || target.pay_rate === undefined ? null : Number(target.pay_rate);
    const oldResp =
      target.responsibility_pay === null || target.responsibility_pay === undefined ? null : Number(target.responsibility_pay);
    if ((existing.data ?? []).length === 0 && week > HISTORY_SEED_WEEK && (oldType || oldRate !== null || oldResp !== null)) {
      const seed = await admin.from("employee_pay_history").upsert(
        {
          employee_id: target.id,
          effective_week: HISTORY_SEED_WEEK,
          pay_type: oldType,
          pay_rate: oldRate !== null && oldRate >= 0 ? oldRate : null,
          responsibility_pay: oldResp !== null && oldResp >= 0 ? oldResp : null,
        },
        { onConflict: "employee_id,effective_week", ignoreDuplicates: true },
      );
      if (seed.error) return { ok: false, status: 500, error: seed.error.message };
    }

    let { error } = await admin.from("employee_pay_history").upsert(
      {
        employee_id: target.id,
        effective_week: week,
        ...next,
        created_by: byId,
        created_at: new Date().toISOString(),
      },
      { onConflict: "employee_id,effective_week" },
    );
    if (error && /order_pay/.test(error.message ?? "")) {
      if (needsOrderPay) return { ok: false, status: 409, error: NEED_060 };
      ({ error } = await admin
        .from("employee_pay_history")
        .upsert(
          { employee_id: target.id, effective_week: week, ...base, created_by: byId, created_at: new Date().toISOString() },
          { onConflict: "employee_id,effective_week" },
        ));
    }
    if (error) return { ok: false, status: 500, error: error.message };

    // Keep the employee columns equal to the latest pay (older screens read them).
    let upd = await admin.from("employees").update(next).eq("id", target.id);
    if (upd.error && /order_pay/.test(upd.error.message ?? "")) upd = await admin.from("employees").update(base).eq("id", target.id);
    if (upd.error && /responsibility_pay/.test(upd.error.message ?? "")) {
      upd = await admin.from("employees").update({ pay_type: next.pay_type, pay_rate: next.pay_rate }).eq("id", target.id);
    }
    if (upd.error) return { ok: false, status: 500, error: upd.error.message };

  return { ok: true, week };
}

export async function hasFoldColumns(admin: Admin): Promise<boolean> {
  const { error } = await admin.from("employee_pay_history").select("fold_pay_rate").limit(1);
  return !error;
}

/**
 * The pay by job type, from its two rows; empty when never set. Throws when it
 * can't be read: an empty answer would be shown as "nothing set", and saved.
 */
export async function loadPayDefaults(admin: Admin): Promise<{ defaults: PayDefaults; hasWeekRow: boolean }> {
  const { data, error } = await admin.from("system_settings").select("key, value").in("key", [PAY_DEFAULTS_KEY, WEEK_PAY_KEY]);
  if (error) throw new Error(`pay defaults: ${error.message}`);
  const rows = (data ?? []) as { key: string; value: unknown }[];
  const week = rows.find((r) => r.key === WEEK_PAY_KEY);
  return { defaults: joinPayDefaults(rows.find((r) => r.key === PAY_DEFAULTS_KEY)?.value ?? null, week?.value), hasWeekRow: Boolean(week) };
}

export async function readPayDefaults(admin: Admin): Promise<PayDefaults> {
  return (await loadPayDefaults(admin)).defaults;
}

