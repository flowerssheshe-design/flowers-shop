import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { CourierSchema } from "@/lib/staff/ops/schemas";
import { resolveWeek } from "@/lib/staff/ops/week-range";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Set the week's "אחראי דוכנים" (one for all the stalls on Friday), or clear it
 * with employee_id: null — then it is the ops manager, the default.
 */
export async function PUT(req: Request) {
  const guard = await requireStaff("schedule");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, CourierSchema);
  if (!body.ok) return body.response;

  try {
    const settings = await getServerSettings();
    const { weekStart } = resolveWeek(body.data.week, settings);
    const admin = createAdminClient();

    if (body.data.employee_id === null) {
      const { error } = await admin.from("week_assignments").delete().eq("week_start", weekStart).eq("assignment", "stalls_lead");
      if (error) return serverError(error, "stalls lead clear");
      return NextResponse.json({ stallsLeadId: null });
    }

    const { data: emp, error: empErr } = await admin
      .from("employees")
      .select("id, is_active, deleted_at")
      .eq("id", body.data.employee_id)
      .maybeSingle();
    if (empErr) return serverError(empErr, "stalls lead employee");
    if (!emp || emp.is_active !== true || emp.deleted_at) return jsonError("אפשר לבחור רק עובד פעיל.", 400);

    const { error } = await admin.from("week_assignments").upsert(
      { week_start: weekStart, assignment: "stalls_lead", employee_id: body.data.employee_id, created_by: guard.session.employee.id },
      { onConflict: "week_start,assignment" },
    );
    if (error) {
      if (/assignment_check/.test(error.message)) return jsonError("צריך להריץ את מיגרציה 057 כדי לבחור אחראי דוכנים.", 409);
      return serverError(error, "stalls lead upsert");
    }
    return NextResponse.json({ stallsLeadId: body.data.employee_id });
  } catch (e) {
    return serverError(e, "stalls lead PUT");
  }
}
