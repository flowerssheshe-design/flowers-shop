/**
 * A short number for people ("הזמנה 48213"), made from the order's id, so the
 * customer and the staff see the same one. For talking, not for looking up:
 * two orders could rarely share it.
 */
export function orderNumber(id: string): string {
  const n = Number.parseInt(id.replace(/-/g, "").slice(0, 10), 16);
  return Number.isFinite(n) ? String(10000 + (n % 90000)) : "";
}
