import "server-only";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import {
  STAFF_ROLES,
  STAFF_SESSION_COOKIE,
  verifyToken,
  type StaffRole,
  type TokenPayload,
} from "@/lib/signed-token";

export type StaffEmployee = {
  id: string;
  full_name: string;
  role: StaffRole;
  /** Every responsibility (owner / ops_manager / customer_manager). */
  roles: string[];
  work_types: string[];
  /** This week's Friday "אחראי דוכנים" (when it isn't the ops manager by default). */
  stalls_lead?: boolean;
};

/** Is this person the stalls lead set for the current week? (false before migration 057) */
async function isStallsLead(admin: ReturnType<typeof createAdminClient>, employeeId: string): Promise<boolean> {
  try {
    const week = currentBusinessWeek(await getServerSettings());
    const { data, error } = await admin
      .from("week_assignments")
      .select("employee_id")
      .eq("week_start", week.weekStart)
      .eq("assignment", "stalls_lead")
      .maybeSingle();
    if (error) return false;
    return (data as { employee_id?: string | null } | null)?.employee_id === employeeId;
  } catch {
    return false;
  }
}

export type StaffSession = {
  employee: StaffEmployee;
  token: TokenPayload;
};

/**
 * Verifies the staff session cookie AND re-reads the employee from the DB
 * (must still exist and be active). Role / work types come from the DB, not the token.
 */
export async function getStaffSession(): Promise<StaffSession | null> {
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(STAFF_SESSION_COOKIE)?.value;
  } catch {
    return null;
  }
  const token = verifyToken(raw);
  if (!token || token.k !== "staff" || !token.eid) return null;

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("employees")
      .select("*")
      .eq("id", token.eid)
      .maybeSingle();
    if (error || !data || data.is_active !== true || data.deleted_at) return null;
    if (!STAFF_ROLES.includes(data.role as StaffRole)) return null;
    const roles: string[] = Array.isArray(data.roles) ? data.roles.map(String) : data.role === "worker" ? [] : [String(data.role)];
    // Owners and ops managers close Friday anyway; only others need the weekly slot.
    const manager = [data.role, ...roles].some((r) => r === "owner" || r === "ops_manager");
    return {
      token,
      employee: {
        id: String(data.id),
        full_name: String(data.full_name ?? ""),
        role: data.role as StaffRole,
        roles,
        work_types: Array.isArray(data.work_types) ? data.work_types.map(String) : [],
        stalls_lead: manager ? false : await isStallsLead(admin, String(data.id)),
      },
    };
  } catch (e) {
    console.error("getStaffSession failed:", e);
    return null;
  }
}
