// "בוצע" pills on the ops manager's week screen. A task is done only when it
// was really done this week, never because there was nothing to do yet.

export type SplitStatusInput = {
  lockedAt: string | null;
  supplierOrdered?: boolean;
  /** toSplit: what there is to split (ordered minus website orders); older payloads only have live. */
  products: { live: number; toSplit?: number; plan: Record<string, number> }[];
};

/**
 * "חלוקה לדוכנים" is done when the stalls were locked, or when the supplier
 * order is locked and a split was saved that leaves nothing of what came.
 */
export function splitDone(d: SplitStatusInput): boolean {
  if (d.lockedAt) return true;
  if (d.supplierOrdered !== true) return false;
  const pool = (p: { live: number; toSplit?: number }) => p.toSplit ?? p.live;
  const coming = d.products.filter((p) => pool(p) > 0);
  if (coming.length === 0) return false;
  const given = (p: { plan: Record<string, number> }) => Object.values(p.plan).reduce((a, b) => a + (b || 0), 0);
  if (!coming.some((p) => given(p) > 0)) return false;
  // More was ordered after the split was saved: what was added still needs splitting.
  return coming.every((p) => given(p) >= pool(p));
}

/** "שיבוץ עובדים" is done when every stall has a seller, and there is a driver and a courier. */
export function scheduleDone(d: { stalls: { people: unknown[] }[]; driver: unknown; courier: unknown }): boolean {
  return d.stalls.length > 0 && d.stalls.every((s) => s.people.length > 0) && !!d.driver && !!d.courier;
}

/**
 * How many of Friday's places have someone: every stall, the driver, folding and
 * the courier. With no folder chosen the driver folds, so folding is not missing.
 */
export function fridayStaffing(d: { stalls: { people: unknown[] }[]; driver: unknown; folder: unknown; courier: unknown }): { filled: number; places: number } {
  const rest = [d.driver, d.folder ?? d.driver, d.courier];
  return { filled: d.stalls.filter((s) => s.people.length > 0).length + rest.filter(Boolean).length, places: d.stalls.length + rest.length };
}
