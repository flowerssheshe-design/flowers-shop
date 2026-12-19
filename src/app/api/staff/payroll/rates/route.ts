import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import { PAID_RESPONSIBILITIES, isOwnerEmployee } from "@/lib/staff/payroll";
import { HISTORY_SEED_WEEK } from "@/lib/staff/pay-context";
import { isMissingTableError } from "@/lib/staff/owner/data";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { RateSchema, loadPayrollEmployees, writePay } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;


/**
 * Sets an employee's pay from this business week on. Earlier weeks keep the
 * pay they had: the change is stored in employee_pay_history with
 * effective_week = this week's Sunday (saving twice in a week overwrites that
 * week's row). employees.pay_type / pay_rate / responsibility_pay are kept
 * equal to the latest values for older screens.
 */
export async function PUT(req: Request) {
  const guard = await requireStaff("payroll");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, RateSchema);
  if (!body.ok) return body.response;
  const v = body.data;

  try {
    const admin = createAdminClient();
    const [target] = await loadPayrollEmployees(admin, v.employee_id);
    if (!target || target.deleted_at) return jsonError("עובד לא נמצא", 404);
    if (isOwnerEmployee(target)) return jsonError("מנהלים ראשיים לא מקבלים שכר במערכת.", 400);

    const roles = Array.isArray(target.roles) ? [...target.roles, target.role] : [target.role];
    const paysResponsibility = roles.some((r) => PAID_RESPONSIBILITIES.includes(r));
    if (!paysResponsibility && v.responsibility_pay !== null && v.responsibility_pay > 0) {
      return jsonError("שכר על אחריות רק למנהל תפעול או לאחראי לקוחות ואתר.", 400);
    }
    const round = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
    const base = {
      pay_type: v.pay_type,
      pay_rate: v.pay_type ? round(v.pay_rate) : null,
      responsibility_pay: paysResponsibility ? round(v.responsibility_pay) : null,
    };
    // order_pay (migration 060) only when the screen sent it; older screens leave it as it was.
    const withOrders = v.order_pay === undefined ? base : { ...base, order_pay: round(v.order_pay) };
    // Folding's own rate (migration 062) only when the screen sent it.
    const next =
      v.fold_pay_rate === undefined
        ? withOrders
        : { ...withOrders, fold_pay_type: v.fold_pay_rate === null ? null : v.fold_pay_type ?? "per_shift", fold_pay_rate: round(v.fold_pay_rate) };

    const res = await writePay(admin, target, next, guard.session.employee.id, (v.order_pay ?? 0) > 0);
    if (!res.ok) return res.status === 500 ? serverError(res.error, "payroll rates") : jsonError(res.error, res.status);
    const week = res.week;

    return NextResponse.json({ ok: true, employee_id: target.id, effective_week: week, ...next });
  } catch (e) {
    return serverError(e, "payroll rates");
  }
}

