// What each stall gets for Friday, as the stalls page shows it on each stall's
// card: from Thursday's split (proposed or approved), and after the driver's
// first "הורדתי" from the stalls' real stock. Pure, shared by the page and tests.

export type SplitViewProduct = {
  id: string;
  title: string;
  /** After the lock: the stall's real free stock. */
  stallFree: Record<string, number>;
  /** Before the lock: the free part as planned from what was ordered. */
  planned?: Record<string, number>;
  /** Website orders pinned to the stall. */
  pickups: Record<string, number>;
};

export type SplitView = {
  lockedAt: string | null;
  /** "count" = the ops manager saved the split; otherwise it is the system's suggestion. */
  mode?: string;
  products: SplitViewProduct[];
};

export type StallFridayLine = { product_id: string; title: string; qty: number; orders: number };

export function stallFridayStock(d: SplitView, stallId: string): StallFridayLine[] {
  const out: StallFridayLine[] = [];
  for (const p of d.products) {
    const free = (d.lockedAt ? p.stallFree : p.planned ?? p.stallFree)[stallId] ?? 0;
    const orders = p.pickups[stallId] ?? 0;
    if (free + orders <= 0) continue;
    out.push({ product_id: p.id, title: p.title, qty: free + orders, orders });
  }
  return out;
}

/** The block's title: approved / proposed / at the stall. */
export function stallFridayTitle(d: SplitView): string {
  if (d.lockedAt) return "בדוכן (אחרי הפריקה)";
  return d.mode === "count" ? "לשישי · לפי החלוקה" : "לשישי · הצעת חלוקה";
}
