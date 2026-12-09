import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { forgetCallTargets } from "@/lib/staff/shell-server";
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
};

export type StaffSession = {
  employee: StaffEmployee;
  token: TokenPayload;
};

/**
 * Verifies the staff session cookie AND re-reads the employee from the DB
 * (must still exist and be active). Role / work types come from the DB, not the token.
 * The layout and the page of one request share a single read (React cache).
 */
export const getStaffSession = cache(readStaffSession);

async function readStaffSession(): Promise<StaffSession | null> {
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(STAFF_SESSION_COOKIE)?.value;
  } catch {
    return null;
  }
  const token = verifyToken(raw);
  if (!token || token.k !== "staff" || !token.eid) return null;
  // Nearly every staff page and API needs the settings right after: start them now.
  void getServerSettings();
  const employee = await cachedEmployee(token.eid);
  return employee ? { token, employee } : null;
}

/**
 * Opening a page reads the employee for the page and again for each of its
 * API calls, each a slow trip to the database. A found employee is kept for a
 * few seconds; a removed or blocked one is never kept, and changes to the team
 * call forgetStaffSessions(), so access ends at once on this server.
 */
const EMPLOYEE_TTL_MS = 10_000;
const employeeMemo = new Map<string, { at: number; value: Promise<StaffEmployee | null> }>();

/** Call after changing an employee (role, blocked…). */
export function forgetStaffSessions(): void {
  employeeMemo.clear();
  forgetCallTargets();
}

function cachedEmployee(id: string): Promise<StaffEmployee | null> {
  if (process.env.NODE_ENV === "test") return readEmployee(id);
  const now = Date.now();
  const hit = employeeMemo.get(id);
  if (hit && now - hit.at <= EMPLOYEE_TTL_MS) return hit.value;
  const entry = { at: now, value: readEmployee(id) };
  employeeMemo.set(id, entry);
  void entry.value.then((e) => {
    if (!e && employeeMemo.get(id) === entry) employeeMemo.delete(id);
  });
  return entry.value;
}

async function readEmployee(id: string): Promise<StaffEmployee | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("employees")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error || !data || data.is_active !== true || data.deleted_at) return null;
    if (!STAFF_ROLES.includes(data.role as StaffRole)) return null;
    const roles: string[] = Array.isArray(data.roles) ? data.roles.map(String) : data.role === "worker" ? [] : [String(data.role)];
    return {
      id: String(data.id),
      full_name: String(data.full_name ?? ""),
      role: data.role as StaffRole,
      roles,
      work_types: Array.isArray(data.work_types) ? data.work_types.map(String) : [],
    };
  } catch (e) {
    console.error("getStaffSession failed:", e);
    return null;
  }
}
