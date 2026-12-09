// The driver's "מה הגיע מהספק?" (docs/stock-plan.md §5.3, decision 9): what
// really came per bouquet, a bouquet that came without being ordered, and a
// similar bouquet that came instead of an ordered one. Pure, for the screen and tests.

export type Got = Record<string, number>;

/**
 * "הגיע אחר במקום": `n` of `to` came instead of `from`. `from` goes down (never
 * below 0) and `to` goes up by the same number. `base` is what `to` stands at
 * when it isn't in `got` yet (0 for a bouquet that wasn't ordered).
 */
export function applySubstitute(got: Got, from: string, to: string, n: number, base = 0): Got {
  if (from === to) return got;
  const have = Math.max(0, got[from] ?? 0);
  const moved = Math.max(0, Math.min(Math.floor(n), have));
  if (moved === 0) return got;
  return { ...got, [from]: have - moved, [to]: (got[to] ?? base) + moved };
}

/**
 * The saves to send, more-arrived first: a substitute is in stock before the
 * ordered one goes down, so a failed decrease never leaves the swap half done
 * in the wrong direction. Unchanged bouquets are left out.
 */
export function arrivalSaves(got: Got, start: Got): { product_id: string; received_qty: number }[] {
  const delta = ([pid, n]: [string, number]) => n - (start[pid] ?? 0);
  return Object.entries(got)
    .filter((e) => delta(e) !== 0)
    .sort((a, b) => delta(b) - delta(a))
    .map(([product_id, received_qty]) => ({ product_id, received_qty }));
}

/**
 * Where extra bouquets from the supplier go (plan 5.3): the stall that got the
 * most of this bouquet in the split, as the stall that sells it best; on a tie,
 * the one that got the most bouquets in all. The driver can pick another.
 */
export function surplusStall(
  distributed: Record<string, Record<string, number>>,
  productId: string,
  stallIds: string[],
): string | null {
  let best: string | null = null;
  let bestKey: [number, number] = [-1, -1];
  for (const id of stallIds) {
    const row = distributed[id] ?? {};
    const key: [number, number] = [Number(row[productId]) || 0, Object.values(row).reduce((a, n) => a + (Number(n) || 0), 0)];
    if (key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) {
      best = id;
      bestKey = key;
    }
  }
  return best;
}

/** The seller's opening count matches what the driver marked (zeros count as missing). */
export function sameDrop(dropped: Record<string, number> | null, counts: Record<string, number>): boolean {
  if (!dropped) return false;
  const ids = new Set([...Object.keys(dropped), ...Object.keys(counts)]);
  for (const id of ids) if ((Number(dropped[id]) || 0) !== (Number(counts[id]) || 0)) return false;
  return true;
}
