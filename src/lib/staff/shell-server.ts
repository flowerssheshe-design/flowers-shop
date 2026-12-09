import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole, type StaffIdentity } from "@/lib/staff/access";
import { callTargetsFor, type CallCandidate, type CallTarget } from "@/lib/staff/shell";

/**
 * The managers' names and phones change rarely, and every page load needs
 * them: kept for a minute. A failed read is not kept.
 */
const TTL_MS = 60_000;
let memo: { at: number; value: Promise<CallCandidate[] | null> } | null = null;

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

/** Who the call button at the top of the staff app rings for this person. */
export async function loadCallTargets(me: StaffIdentity & { id: string }): Promise<CallTarget[]> {
  if (hasRole(me, "owner")) return [];
  const now = Date.now();
  if (process.env.NODE_ENV === "test" || !memo || now - memo.at > TTL_MS) {
    const entry = { at: now, value: readManagers() };
    memo = entry;
    void entry.value.then((v) => {
      if (!v && memo === entry) memo = null;
    });
  }
  const people = await memo.value;
  return people ? callTargetsFor(me, people) : [];
}

/** Call after changing the team, so a new phone or manager shows at once. */
export function forgetCallTargets(): void {
  memo = null;
}
