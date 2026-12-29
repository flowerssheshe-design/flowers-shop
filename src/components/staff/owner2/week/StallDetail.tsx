"use client";

import { Muted, Warn, ils } from "@/components/staff/ui/kit";

export type ClosingLite = {
  stalls: {
    stall: { id: string; name: string };
    dropped: { at: string } | null;
    lines: { product_id: string; title: string; dropped: number; transfers_in: number; transfers_out: number; sold: number; orders: number }[];
    totals: { dropped: number; sold: number; orders: number };
    cashExpected: number;
    /** The ops manager's final closing, once saved. */
    saved?: { cash_counted: number | null; donated: Record<string, number> } | null;
  }[];
  digital?: Record<string, number>;
  /** The seller's "סגרתי דוכן": what is left, the cash in the till, and the change put in at opening. */
  seller?: Record<string, { left: Record<string, number>; cash: number | null; at: string; openingCash: number | null }>;
};

export type StallLite = ClosingLite["stalls"][number];

/**
 * One stall opened (owner, 2026-12-10): per bouquet what it had, sold, website
 * orders and left; then the money: cash, Bit / PayBox, and the seller's count.
 */
export function StallDetail({ s, digital, closed }: { s: StallLite; digital: number; closed?: NonNullable<ClosingLite["seller"]>[string] }) {
  const rows = s.lines.map((l) => {
    const had = l.dropped + l.transfers_in - l.transfers_out;
    const left = closed ? (closed.left[l.product_id] ?? 0) : Math.max(0, had - l.sold - l.orders);
    return { ...l, had, left };
  });
  const sum = rows.reduce((a, r) => ({ had: a.had + r.had, sold: a.sold + r.sold, orders: a.orders + r.orders, left: a.left + r.left }), { had: 0, sold: 0, orders: 0, left: 0 });
  const countedCash = closed?.cash != null ? closed.cash - (closed.openingCash ?? 0) : null;
  const cell = "px-1 py-1.5 text-center tabular-nums";
  return (
    <div className="text-sm">
      {rows.length === 0 ? (
        <Muted className="py-2">עוד לא הורדו זרים</Muted>
      ) : (
        <table className="w-full">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 text-start font-normal">זר</th>
              <th className={`${cell} font-normal`}>היה</th>
              <th className={`${cell} font-normal`}>נמכר</th>
              <th className={`${cell} font-normal`}>הזמנות</th>
              <th className={`${cell} font-normal`}>{closed ? "נשאר" : "אמור להישאר"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id} className="border-t border-black/5">
                <td className="py-1.5">
                  {r.title}
                  {(r.transfers_in > 0 || r.transfers_out > 0) && (
                    <span className="text-xs text-muted-foreground">
                      {r.transfers_in > 0 ? ` · +${r.transfers_in} הועברו אליו` : ""}
                      {r.transfers_out > 0 ? ` · −${r.transfers_out} הועברו ממנו` : ""}
                    </span>
                  )}
                </td>
                <td className={cell}>{r.had}</td>
                <td className={cell}>{r.sold}</td>
                <td className={cell}>{r.orders}</td>
                <td className={cell}>{r.left}</td>
              </tr>
            ))}
            <tr className="border-t border-black/10 font-medium">
              <td className="py-1.5">סה״כ</td>
              <td className={cell}>{sum.had}</td>
              <td className={cell}>{sum.sold}</td>
              <td className={cell}>{sum.orders}</td>
              <td className={cell}>{sum.left}</td>
            </tr>
          </tbody>
        </table>
      )}
      <div className="mt-2 flex flex-col gap-0.5 rounded-lg bg-black/[0.03] px-2.5 py-2">
        <div className="flex justify-between">
          <span>מזומן (לפי המכירות)</span>
          <b className="font-medium">{ils(s.cashExpected)}</b>
        </div>
        <div className="flex justify-between">
          <span>ביט / פייבוקס</span>
          <b className="font-medium">{ils(digital)}</b>
        </div>
        <div className="flex justify-between border-t border-black/5 pt-1">
          <span>סה״כ</span>
          <b className="font-medium">{ils(s.cashExpected + digital)}</b>
        </div>
        {closed && (
          <>
            {closed.openingCash != null && (
              <div className="flex justify-between text-muted-foreground">
                <span>עודף בפתיחה</span>
                <span>{ils(closed.openingCash)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>המוכר ספר בסגירה</span>
              <b className="font-medium">{countedCash === null ? "—" : ils(countedCash)}</b>
            </div>
            {countedCash !== null && countedCash !== s.cashExpected && (
              <Warn className="text-[13px]">{countedCash < s.cashExpected ? `חסר ${ils(s.cashExpected - countedCash)} במזומן` : `עודף ${ils(countedCash - s.cashExpected)} במזומן`}</Warn>
            )}
          </>
        )}
      </div>
    </div>
  );
}
