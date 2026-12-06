// An order manager's own tracking link: made by itself the moment someone
// gets the "אחראי הזמנות" (customer_manager) role, so orders through it can be
// paid to them (order_pay, set by the owner on the pay page). Needs
// migration 060 (tracking_links.employee_id); before it, nothing happens.

type Admin = ReturnType<typeof import("@/lib/supabase/admin").createAdminClient>;

/**
 * "lev-4821": short, clean and the same for everyone, so it looks good when
 * shared ("לתת מהלב"). The number comes from the employee id; a retry takes
 * another part of it. The owner can change the code in שיווק ← קישורים.
 * Migration 060 makes the same slug for order managers that exist already.
 */
export function ownLinkSlug(employeeId: string, attempt = 0): string {
  const hex = employeeId.replace(/[^a-f0-9]/gi, "").toLowerCase();
  const part = hex.slice(attempt * 6, attempt * 6 + 6) || "0";
  const n = parseInt(part, 16) % 10000;
  return `lev-${String(n).padStart(4, "0")}`;
}

export function isOrderManager(e: { role?: string | null; roles?: string[] | null }): boolean {
  const all = [e.role ?? "", ...(e.roles ?? [])];
  return all.includes("customer_manager") || all.includes("marketing");
}

/**
 * Makes the employee's own link if they are an order manager and have none.
 * Never throws: a failure here must not fail saving the employee.
 */
export async function ensureOwnLink(
  admin: Admin,
  e: { id: string; full_name: string; role?: string | null; roles?: string[] | null; is_active?: boolean | null },
): Promise<void> {
  if (!isOrderManager(e) || e.is_active === false) return;
  try {
    const has = await admin.from("tracking_links").select("id").eq("employee_id", e.id).limit(1);
    if (has.error) {
      // Before migration 060 there is no employee_id: nothing to do.
      if (!/employee_id/.test(has.error.message ?? "")) console.error("own link check:", has.error);
      return;
    }
    if ((has.data ?? []).length > 0) return;
    for (let attempt = 0; attempt < 5; attempt++) {
      const { error } = await admin.from("tracking_links").insert({
        name: `הקישור של ${e.full_name}`,
        slug: ownLinkSlug(e.id, attempt),
        source: "עובד",
        employee_id: e.id,
      });
      if (!error) return;
      if (error.code !== "23505") {
        console.error("own link insert:", error);
        return;
      }
    }
  } catch (err) {
    console.error("own link:", err);
  }
}
