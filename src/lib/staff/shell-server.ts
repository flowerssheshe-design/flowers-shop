import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole, type StaffIdentity } from "@/lib/staff/access";
import { callTargetsFor, type CallCandidate, type CallTarget, type WeekCrew } from "@/lib/staff/shell";
import { getServerSettings } from "@/lib/settings-server";
import { addDays, currentBusinessWeek } from "@/lib/staff/week";

/**
 * The managers' names and phones change rarely, and every page load needs
 * them: kept for a minute. A failed read is not kept.
 */
const TTL_MS = 60_000;
type Known = { people: CallCandidate[]; crew: WeekCrew };
let memo: { at: number; value: Promise<Known | null> } | null = null;

/** This week's Friday crew: driver (supply shift), courier (week assignment), sellers. */
async function readCrew(): Promise<WeekCrew> {
  const crew: Required<WeekCrew> = { drivers: [], couriers: [], sellers: [], folders: [] };
  try {
    const admin = createAdminClient();
    const week = currentBusinessWeek(await getServerSettings(), new Date());
    const friday = addDays(week.weekStart, 5);
    const [shifts, courier] = await Promise.all([
      admin.from("shifts").select("employee_id, shift_type").eq("work_date", friday),
      admin.from("week_assignments").select("employee_id").eq("week_start", week.weekStart).eq("assignment", "courier"),
    ]);
    for (const r of (shifts.data ?? []) as { employee_id: string | null; shift_type: string }[]) {
      if (!r.employee_id) continue;
      if (r.shift_type === "supply") crew.drivers.push(String(r.employee_id));
      else if (r.shift_type === "stall") crew.sellers.push(String(r.employee_id));
      else if (r.shift_type === "courier") crew.couriers.push(String(r.employee_id));
      else if (r.shift_type === "fold") crew.folders.push(String(r.employee_id));
    }
    // No folder scheduled: the driver folds too (the default).
    if (crew.folders.length === 0) crew.folders = [...crew.drivers];
    for (const r of (courier.data ?? []) as { employee_id: string | null }[]) {
      if (r.employee_id) crew.couriers.push(String(r.employee_id));
    }
  } catch {
    // No crew: managers only.
  }
  return crew;
}

async function readKnown(): Promise<Known | null> {
  const [people, crew] = await Promise.all([readManagers(), readCrew()]);
  return people ? { people, crew } : null;
}

async function readManagers(): Promise<CallCandidate[] | null> {
  try {
    // "*" so it works before and after the roles column; only these fields leave this file.
    const { data, error } = await createAdminClient().from("employees").select("*");
    if (error) return null;
    return ((data ?? []) as Record<string, unknown>[])
      .filter((r) => !r.deleted_at)
      .map((r) => ({
        id: String(r.id),
        full_name: String(r.full_name ?? ""),
        phone: r.phone ? String(r.phone) : null,
        role: String(r.role ?? ""),
        roles: Array.isArray(r.roles) ? r.roles.map(String) : null,
        is_active: r.is_active === true,
      }));
  } catch {
    return null;
  }
}

async function loadKnown(): Promise<Known | null> {
  const now = Date.now();
  if (process.env.NODE_ENV === "test" || !memo || now - memo.at > TTL_MS) {
    const entry = { at: now, value: readKnown() };
    memo = entry;
    void entry.value.then((v) => {
      if (!v && memo === entry) memo = null;
    });
  }
  return memo.value;
}

/** Who the call button at the top of the staff app rings for this person. */
export async function loadCallTargets(me: StaffIdentity & { id: string }): Promise<CallTarget[]> {
  const known = await loadKnown();
  return known ? callTargetsFor(me, known.people, known.crew) : [];
}

/** Is this person scheduled at a stall this Friday? (A manager then gets the "דוכן" tab.) */
export async function isAtStall(id: string): Promise<boolean> {
  return (await loadKnown())?.crew.sellers.includes(id) ?? false;
}

/** Call after changing the team, so a new phone or manager shows at once. */
export function forgetCallTargets(): void {
  memo = null;
}
