import type { SupabaseClient } from "@supabase/supabase-js";

// Where a website order came from: the tracking link it was made through
// (orders.tracking_link_id). An employee's own link shows the employee's name.

export type LinkInfo = { id: string; name: string; employee_id: string | null };

/** The label shown next to an order: "name (עובד)" for an employee's own link, the link's name, or null (the regular site link). */
export function sourceLabel(linkId: unknown, links: Map<string, LinkInfo>, employees: Map<string, string>): string | null {
  if (!linkId) return null;
  const link = links.get(String(linkId));
  if (!link) return null;
  if (link.employee_id && employees.has(link.employee_id)) return `${employees.get(link.employee_id)!} (עובד)`;
  return link.name || null;
}

/** The links (and their employees) behind these orders, in two small reads. */
export async function loadOrderSources(
  admin: SupabaseClient,
  rows: Record<string, unknown>[],
): Promise<(linkId: unknown) => string | null> {
  const ids = Array.from(new Set(rows.map((r) => r.tracking_link_id).filter(Boolean).map(String)));
  const links = new Map<string, LinkInfo>();
  const employees = new Map<string, string>();
  if (ids.length) {
    // "*": employee_id exists only after migration 060.
    const { data } = await admin.from("tracking_links").select("*").in("id", ids);
    for (const l of (data ?? []) as Record<string, unknown>[]) {
      links.set(String(l.id), { id: String(l.id), name: String(l.name ?? ""), employee_id: l.employee_id ? String(l.employee_id) : null });
    }
    const empIds = Array.from(new Set(Array.from(links.values()).map((l) => l.employee_id).filter(Boolean) as string[]));
    if (empIds.length) {
      const { data: emps } = await admin.from("employees").select("id, full_name").in("id", empIds);
      for (const e of emps ?? []) employees.set(String(e.id), String(e.full_name));
    }
  }
  return (linkId) => sourceLabel(linkId, links, employees);
}
