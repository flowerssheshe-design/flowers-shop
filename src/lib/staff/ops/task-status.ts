// "בוצע" pills on the ops manager's week screen. A task is done only when it
// was really done this week, never because there was nothing to do yet.

export type SplitStatusInput = {
  lockedAt: string | null;
  supplierOrdered?: boolean;
  products: { live: number; plan: Record<string, number> }[];
};

/**
 * "חלוקה לדוכנים" is done when the stalls were locked, or when the supplier
 * order is locked and a split was saved that leaves nothing of what came.
 */
export function splitDone(d: SplitStatusInput): boolean {
  if (d.lockedAt) return true;
  if (d.supplierOrdered !== true) return false;
  const coming = d.products.filter((p) => p.live > 0);
  if (coming.length === 0) return false;
  const given = (p: { plan: Record<string, number> }) => Object.values(p.plan).reduce((a, b) => a + (b || 0), 0);
  if (!coming.some((p) => given(p) > 0)) return false;
  return coming.every((p) => given(p) >= p.live);
}

/** "שיבוץ עובדים" is done when every stall has a seller, and there is a driver and a courier. */
export function scheduleDone(d: { stalls: { people: unknown[] }[]; driver: unknown; courier: unknown }): boolean {
  return d.stalls.length > 0 && d.stalls.every((s) => s.people.length > 0) && !!d.driver && !!d.courier;
}
