// Friday after closing (owner, 2026-12-10): every stall side by side, with
// three numbers for the cash and for what was left: what the list says,
// what the seller counted at "סגרתי דוכן", and the ops manager's final
// closing. Pure, so the owner's "שישי חי" and the tests share it.

export type CompareLine = { product_id: string; dropped: number; transfers_in: number; transfers_out: number; sold: number; orders: number };

export type CompareStall = {
  stall: { id: string; name: string };
  lines: CompareLine[];
  /** Cash the stall should hand in, by its sales. */
  cashExpected: number;
  /** The ops manager's final closing, if saved. */
  saved?: { cash_counted: number | null; donated: Record<string, number> } | null;
};

export type SellerClose = { left: Record<string, number>; cash: number | null; openingCash?: number | null };

/** Three takes on one number; null where that step did not happen yet. */
export type Three = { list: number; seller: number | null; final: number | null };

export type CompareRow = {
  stall_id: string;
  name: string;
  cash: Three;
  left: Three;
  /** The closing that counts: final if saved, else the seller's. Positive = more than the list. */
  cashGap: number | null;
  /** Bouquets missing against the list (positive = fewer left than should be). */
  leftGap: number | null;
  /** The ops manager changed what the seller counted. */
  finalChanged: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

const listLeft = (l: CompareLine) => Math.max(0, l.dropped + l.transfers_in - l.transfers_out - l.sold - l.orders);

export function compareClosings(stalls: CompareStall[], seller: Record<string, SellerClose> = {}): CompareRow[] {
  return stalls
    .map((s) => {
      const sc = seller[s.stall.id];
      const sellerCash = sc && sc.cash !== null ? r2(sc.cash - (sc.openingCash ?? 0)) : null;
      const sellerLeft = sc ? s.lines.reduce((n, l) => n + (Number(sc.left[l.product_id]) || 0), 0) : null;
      const finalCash = s.saved && s.saved.cash_counted !== null ? r2(s.saved.cash_counted) : null;
      const finalLeft = s.saved ? s.lines.reduce((n, l) => n + (Number(s.saved!.donated[l.product_id]) || 0), 0) : null;
      const cash: Three = { list: r2(s.cashExpected), seller: sellerCash, final: finalCash };
      const left: Three = { list: s.lines.reduce((n, l) => n + listLeft(l), 0), seller: sellerLeft, final: finalLeft };
      const cashCounts = cash.final ?? cash.seller;
      const leftCounts = left.final ?? left.seller;
      return {
        stall_id: s.stall.id,
        name: s.stall.name,
        cash,
        left,
        cashGap: cashCounts === null ? null : r2(cashCounts - cash.list),
        leftGap: leftCounts === null ? null : left.list - leftCounts,
        finalChanged:
          (cash.final !== null && cash.seller !== null && cash.final !== cash.seller) ||
          (left.final !== null && left.seller !== null && left.final !== left.seller),
      };
    })
    .filter((row) => row.cash.seller !== null || row.cash.final !== null || row.left.seller !== null || row.left.final !== null)
    // The biggest money gap first, so what needs a look is on top.
    .sort((a, b) => Math.abs(b.cashGap ?? 0) - Math.abs(a.cashGap ?? 0));
}
