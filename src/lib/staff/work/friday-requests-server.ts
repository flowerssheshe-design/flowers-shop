import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { placementsFrom, weekOfFriday, type Placement } from "./friday-requests";

type Admin = ReturnType<typeof createAdminClient>;

const COLUMNS = "employee_id, work_date, work_types, status, created_at";
type Answer = { data: unknown; error: { message?: string; code?: string } | null };

/** Migration 067 may not be run yet: the same without the time of each job. */
export const noJobTimes = (e: { message?: string } | null | undefined) => /job_times/.test(e?.message ?? "");

/** Reads requests with the time of each job when it is there. */
export async function readRequests<A extends Answer>(read: (columns: string) => PromiseLike<A>): Promise<A> {
  const res = await read(`${COLUMNS}, job_times`);
  return noJobTimes(res.error) ? read(COLUMNS) : res;
}

/** Who works on each of these Fridays, as scheduled now. A failed read throws: "not scheduled" must be sure. */
export async function loadPlacements(admin: Admin, fridays: string[], employeeId?: string): Promise<Map<string, Map<string, Placement[]>>> {
  let shiftQuery = admin
    .from("shifts")
    .select("employee_id, work_date, start_time, end_time, shift_type, stalls(name)")
    .in("work_date", fridays);
  let courierQuery = admin.from("week_assignments").select("week_start, employee_id").eq("assignment", "courier").in("week_start", fridays.map(weekOfFriday));
  if (employeeId) {
    shiftQuery = shiftQuery.eq("employee_id", employeeId);
    courierQuery = courierQuery.eq("employee_id", employeeId);
  }
  const [shifts, couriers] = await Promise.all([shiftQuery, courierQuery]);
  if (shifts.error) throw shifts.error;
  if (couriers.error) throw couriers.error;
  type ShiftRow = { employee_id: string; work_date: string; start_time: string; end_time: string; shift_type: string; stalls: { name: string } | null };
  const rows = ((shifts.data ?? []) as unknown as ShiftRow[]).map((s) => ({
    ...s,
    employee_id: String(s.employee_id),
    work_date: String(s.work_date).slice(0, 10),
    stall_name: s.stalls?.name ?? null,
  }));
  const courierOf = new Map(((couriers.data ?? []) as { week_start: string; employee_id: string }[]).map((c) => [String(c.week_start).slice(0, 10), String(c.employee_id)]));
  return new Map(fridays.map((f) => [f, placementsFrom(rows, courierOf.get(weekOfFriday(f)) ?? null, f)]));
}
