import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import { sundayOf } from "@/lib/staff/pay-context";
import { isOwnerEmployee } from "@/lib/staff/payroll";
import { isMissingTableError } from "@/lib/staff/owner/data";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { loadPayrollEmployees } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "בחרו שבוע"),
  from_employee_id: z.string().uuid({ message: "בחרו עובד" }),
  /** Who gets it instead; null = "נסגר בסכום ששולם" (the rest is not owed). */
  to_employee_id: z.string().uuid({ message: "בחרו עובד" }).nullable(),
  amount: z.number({ invalid_type_error: "כתבו סכום במספרים" }).gt(0, "הסכום צריך להיות גדול מ-0").max(100000, "הסכום גבוה מדי"),
});

/**
 * Moves part of a week's pay: a minus line for one employee and, when there
 * is someone instead, the same plus line for them (one insert). Without
 * `to_employee_id` the minus line alone closes the week for less.
 */
export async function POST(req: Request) {
  const guard = await requireStaff("payroll");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;
  if (v.to_employee_id === v.from_employee_id) return jsonError("בחרו עובד אחר", 400);

  try {
    const admin = createAdminClient();
    const people = await loadPayrollEmployees(admin);
    const byId = new Map(people.map((p) => [p.id, p]));
    const from = byId.get(v.from_employee_id);
    const to = v.to_employee_id ? byId.get(v.to_employee_id) : null;
    if (!from || (v.to_employee_id && (!to || to.deleted_at))) return jsonError("עובד לא נמצא", 404);
    if (to && isOwnerEmployee(to)) return jsonError("מנהלים ראשיים לא מקבלים שכר במערכת.", 400);

    const week = sundayOf(v.week_start);
    if (week > currentBusinessWeek(await getServerSettings()).weekStart) return jsonError("אפשר עד השבוע הנוכחי.", 400);
    const amount = Math.round(v.amount * 100) / 100;
    const base = { week_start: week, source: "manual", created_by: guard.session.employee.id };
    const rows = to
      ? [
          { ...base, employee_id: from.id, amount: -amount, description: `עבר ל${to.full_name}` },
          { ...base, employee_id: to.id, amount, description: `במקום ${from.full_name}` },
        ]
      : [{ ...base, employee_id: from.id, amount: -amount, description: "נסגר בסכום ששולם" }];

    const { error } = await admin.from("payroll_entries").insert(rows);
    if (error) {
      if (/amount_check|violates check/.test(error.message ?? "")) {
        return jsonError("כדי להעביר שכר או לסגור בפחות צריך להריץ את מיגרציה 062.", 409);
      }
      if (isMissingTableError(error)) return jsonError("טבלת התשלומים עוד לא קיימת. צריך להריץ את מיגרציה 039.", 409);
      return serverError(error, "payroll move POST");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e, "payroll move POST");
  }
}
