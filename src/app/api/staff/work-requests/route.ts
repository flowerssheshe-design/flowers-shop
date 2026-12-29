import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageTeam } from "@/lib/staff/access";
import { requireStaff } from "@/lib/staff/guard";
import { NEED_064, missing064 } from "@/lib/staff/join/m064";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { israelDate } from "@/lib/staff/week";
import { askersOf, comingFridays, isFriday, type RequestRow, type WorkRequestsResponse } from "@/lib/staff/work/friday-requests";
import { loadPlacements, readRequests } from "@/lib/staff/work/friday-requests-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** "מי יכול השבוע": who asked to work on ?friday=YYYY-MM-DD (default: the coming one). Owners only. */
export async function GET(req: Request) {
  const guard = await requireStaff("payroll", canManageTeam);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const param = new URL(req.url).searchParams.get("friday");
  if (param && !isFriday(param)) return jsonError("תאריך לא תקין", 400);
  const friday = param ?? comingFridays(israelDate())[0];
  try {
    const admin = createAdminClient();
    const { data, error } = await readRequests((columns) =>
      admin.from("work_requests").select(columns).eq("work_date", friday).in("status", ["open", "accepted", "declined"]),
    );
    if (error) {
      if (missing064(error)) return NextResponse.json({ ready: false, friday, people: [] } satisfies WorkRequestsResponse);
      return serverError(error, "work requests GET");
    }
    const rows = (data ?? []) as unknown as RequestRow[];
    if (rows.length === 0) return NextResponse.json({ ready: true, friday, people: [] } satisfies WorkRequestsResponse);
    const [team, placements] = await Promise.all([
      admin
        .from("employees")
        .select("id, full_name, phone, work_types, is_active")
        .in("id", rows.map((r) => r.employee_id))
        .is("deleted_at", null),
      loadPlacements(admin, [friday]),
    ]);
    if (team.error) return serverError(team.error, "work requests GET team");
    const people = askersOf(rows, (team.data ?? []) as Parameters<typeof askersOf>[1], placements.get(friday) ?? new Map());
    return NextResponse.json({ ready: true, friday, people } satisfies WorkRequestsResponse);
  } catch (e) {
    return serverError(e, "work requests GET");
  }
}

const Body = z.object({
  friday: z.string().refine(isFriday, "תאריך לא תקין"),
  employee_id: z.string().uuid({ message: "בחרו עובד" }),
  /** "Not this time", or taking that back. Saying yes is assigning them in the week plan. */
  declined: z.boolean(),
});

export async function PATCH(req: Request) {
  const guard = await requireStaff("payroll", canManageTeam);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const { friday, employee_id, declined } = body.data;
  try {
    const admin = createAdminClient();
    const change = declined
      ? { status: "declined", decided_by: guard.session.employee.id, decided_at: new Date().toISOString() }
      : { status: "open", decided_by: null, decided_at: null };
    // Never brings back a request the worker took back meanwhile.
    const { data, error } = await admin
      .from("work_requests")
      .update(change)
      .eq("employee_id", employee_id)
      .eq("work_date", friday)
      .neq("status", "cancelled")
      .select("status");
    if (error) return missing064(error) ? jsonError(NEED_064, 409) : serverError(error, "work requests PATCH");
    if ((data ?? []).length === 0) return jsonError("הבקשה הזאת בוטלה בינתיים. רעננו את הדף.", 409);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e, "work requests PATCH");
  }
}
