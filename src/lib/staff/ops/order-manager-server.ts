import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings, invalidateServerSettings } from "@/lib/settings-server";
import { holdsOrders, phoneAfterChange, rolesWithoutOrders, type ManagerPerson } from "./order-manager";
import { resolveRoles } from "./team";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * After a worker was added, edited or deleted: one orders manager only, and
 * customers' messages go to their number. A failure is thrown: the caller says so.
 */
export async function followOrderManager(admin: Admin, before: ManagerPerson | null, after: ManagerPerson | null): Promise<void> {
  const next = phoneAfterChange((await getServerSettings()).order_approval_phone, before, after);
  if (next !== undefined) {
    const { error } = await admin
      .from("system_settings")
      .upsert({ key: "order_approval_phone", value: next, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw new Error(`order_approval_phone: ${error.message}`);
    invalidateServerSettings();
  }
  if (!after || !after.is_active || !holdsOrders(after)) return;
  const { data, error } = await admin.from("employees").select("*");
  if (error) throw error;
  for (const p of (data ?? []) as unknown as ManagerPerson[]) {
    if (String(p.id) === String(after.id) || !holdsOrders(p)) continue;
    const { role, roles } = resolveRoles({ roles: rolesWithoutOrders(p) });
    const res = await admin.from("employees").update({ role, roles }).eq("id", p.id);
    if (res.error) throw res.error;
  }
}
