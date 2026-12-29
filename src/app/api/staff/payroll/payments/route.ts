import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import { sundayOf } from "@/lib/staff/pay-context";
import { isMissingTableError } from "@/lib/staff/owner/data";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { loadPayrollEmployees } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  employee_id: z.string().uuid({ message: "בחרו עובד" }),
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "בחרו שבוע"),
  amount: z.number({ invalid_type_error: "כתבו סכום במספרים" }).gt(0, "הסכום צריך להיות גדול מ-0").max(100000, "הסכום גבוה מדי"),
  note: z.string().trim().max(200).optional(),
  /** What the screen showed as already paid for this week: a payment made meanwhile stops this one. */
  paid_before: z.number().min(0).optional(),
});

const ALREADY = "כבר נרשם תשלום לעובד הזה לשבוע הזה. הדף התעדכן, בדקו כמה נשאר.";

/** The same id for two taps at the same moment (or two owners), so only one of them is saved. */
function paymentId(employeeId: string, week: string, before: string[]): string {
  const h = createHash("sha256").update([employeeId, week, ...before].join("|")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** "שולם": records money actually paid to an employee for a week (owners only). */
export async function POST(req: Request) {
  const guard = await requireStaff("payroll");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;

  try {
    const admin = createAdminClient();
    const [target] = await loadPayrollEmployees(admin, v.employee_id);
    if (!target) return jsonError("עובד לא נמצא", 404);
    // Owners can be paid too: only their share of the stall budget reaches them.
    const week = sundayOf(v.week_start);
    if (week > currentBusinessWeek(await getServerSettings()).weekStart) return jsonError("אפשר לשלם עד השבוע הנוכחי.", 400);

    const before = await admin.from("payroll_payments").select("id, amount").eq("employee_id", target.id).eq("week_start", week);
    if (before.error && !isMissingTableError(before.error)) return serverError(before.error, "payment POST");
    const rows = (before.data ?? []) as { id: string; amount: number | string }[];
    const paid = rows.reduce((s, r) => s + Number(r.amount), 0);
    if (v.paid_before !== undefined && Math.abs(paid - v.paid_before) > 0.009) return jsonError(ALREADY, 409);

    const { data, error } = await admin
      .from("payroll_payments")
      .insert({
        id: paymentId(target.id, week, rows.map((r) => r.id).sort()),
        week_start: week,
        employee_id: target.id,
        amount: Math.round(v.amount * 100) / 100,
        note: v.note || null,
        paid_by: guard.session.employee.id,
      })
      .select("id, week_start, employee_id, amount, note, paid_at")
      .single();
    if (error) {
      if (error.code === "23505") return jsonError(ALREADY, 409);
      if (isMissingTableError(error)) return jsonError("טבלת התשלומים עוד לא קיימת. צריך להריץ את מיגרציה 046.", 409);
      return serverError(error, "payment POST");
    }
    return NextResponse.json({ payment: data });
  } catch (e) {
    return serverError(e, "payment POST");
  }
}
