// "אחראי הזמנות" (owner, 2026-12-28): one person, chosen like every other role,
// in the worker's form on the team page (an owner can hold it too). Customers'
// WhatsApp with the order and the payment receipt goes to this person's own
// number, and they approve on the site. Owners always see, edit and approve.
// The number is the setting order_approval_phone, which the shop reads.

import { hasRole, type StaffRole } from "@/lib/staff/access";
import { normalizePhone } from "@/lib/staff/phone";

export type ManagerPerson = { id: string; phone: string | null; role: StaffRole; roles?: string[] | null; is_active: boolean };

export const holdsOrders = (p: Pick<ManagerPerson, "role" | "roles">) => hasRole({ role: p.role, roles: p.roles ?? [], work_types: [] }, "customer_manager");

/** The person's roles without this one ("marketing" is its old name). */
export function rolesWithoutOrders(p: Pick<ManagerPerson, "role" | "roles">): string[] {
  return (p.roles?.length ? p.roles : [p.role]).filter((r) => r !== "customer_manager" && r !== "marketing" && r !== "worker");
}

/**
 * Someone was added, edited or deleted: the number the messages should go to.
 * Undefined = nothing to change. "" = the shop's own WhatsApp number, until
 * someone is chosen.
 */
export function phoneAfterChange(approvalPhone: string | null | undefined, before: ManagerPerson | null, after: ManagerPerson | null): string | undefined {
  const now = normalizePhone(approvalPhone);
  if (after && after.is_active && holdsOrders(after)) {
    const next = normalizePhone(after.phone);
    return next && next !== now ? next : undefined;
  }
  // They were the one, and no longer are.
  if (before && holdsOrders(before) && now !== null && normalizePhone(before.phone) === now) return "";
  return undefined;
}
