import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageTeam } from "@/lib/staff/access";
import { requireStaff } from "@/lib/staff/guard";
import { viewApplications, type ApplicationRow, type ApplicationsResponse } from "@/lib/staff/join/applications";
import { missing064 } from "@/lib/staff/join/m064";
import { notConfigured, serverError } from "@/lib/staff/ops/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** "רוצים לעבוד": the sign-ups that wait, oldest first. Owners only. */
export async function GET() {
  const guard = await requireStaff("team", canManageTeam);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("worker_applications")
      .select("id, full_name, phone, work_types, status, created_at")
      .eq("status", "new")
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) {
      if (missing064(error)) return NextResponse.json({ ready: false, applications: [] } satisfies ApplicationsResponse);
      return serverError(error, "applications GET");
    }
    const rows = (data ?? []) as ApplicationRow[];
    const phones = rows.map((r) => r.phone);
    const team = phones.length
      ? await admin.from("employees").select("id, full_name, phone, is_active, role, roles, work_types").in("phone", phones).is("deleted_at", null)
      : { data: [], error: null };
    if (team.error) return serverError(team.error, "applications GET team");
    const applications = viewApplications(rows, (team.data ?? []) as Parameters<typeof viewApplications>[1]);
    return NextResponse.json({ ready: true, applications } satisfies ApplicationsResponse);
  } catch (e) {
    return serverError(e, "applications GET");
  }
}
