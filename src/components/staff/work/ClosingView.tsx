"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { cn, formatILS } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime, useStaffData } from "@/lib/staff/work/client";
import { closingTotals, GAP_NEEDS_NOTE, gapNeedsNote, lineGap, type ClosingLine } from "@/lib/staff/work/closing";
import { QtyStepper } from "./QtyStepper";
import { Card, EmptyBlock, ErrorBlock, LoadingBlock, RefreshButton } from "./common";

type StallClosing = {
  stall: { id: string; name: string };
  dropped: { at: string; by: string | null } | null;
  lines: ClosingLine[];
  cashExpected: number;
  saved: { cash_counted: number | null; gap_note: string | null; closed_at: string } | null;
};

/** What the seller typed at "סגרתי דוכן" (migration 061). */
type SellerClose = { left: Record<string, number>; cash: number | null; at: string; openingCash: number | null };

type ClosingData = {
  friday: string;
  seller?: Record<string, SellerClose>;
  ready: boolean;
  stalls: StallClosing[];
  products: { id: string; title: string }[];
  transfers: { id: string; from_stall_id: string; to_stall_id: string; product_id: string; qty: number; created_at: string }[];
};

const POLL_MS = 30_000;

/** The stalls lead's Friday closing: one card per stall, pre-filled; plus "רישום העברה". */
export function ClosingView() {
  const { data, error, loading, reload } = useStaffData<ClosingData>("/api/staff/closing", POLL_MS);

  if (loading && !data) return <LoadingBlock />;
  if (error && !data) return <ErrorBlock text={error} onRetry={() => void reload()} />;
  if (!data) return null;

  return (
    <div className="space-y-4">
      {!data.ready && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          כדי לשמור העברות וסגירה צריך להריץ את מיגרציה 055. עד אז הדף רק מציג.
        </p>
      )}
      <div className="flex justify-end">
        <RefreshButton onClick={() => void reload()} busy={loading} />
      </div>
      <TransferCard data={data} onChanged={() => void reload(true)} />
      {data.stalls.length === 0 ? (
        <EmptyBlock text="אין דוכנים פעילים" />
      ) : (
        data.stalls.map((s) => <StallCard key={s.stall.id} st={s} seller={data.seller?.[s.stall.id] ?? null} onSaved={() => void reload(true)} />)
      )}
    </div>
  );
}

function TransferCard({ data, onChanged }: { data: ClosingData; onChanged: () => void }) {
  const { toast } = useToast();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [product, setProduct] = useState("");
  const [qty, setQty] = useState(1);
  const [saving, setSaving] = useState(false);
  const stallName = useMemo(() => new Map(data.stalls.map((s) => [s.stall.id, s.stall.name])), [data.stalls]);
  const title = useMemo(() => new Map(data.products.map((p) => [p.id, p.title])), [data.products]);
  const ok = from && to && from !== to && product && qty > 0;

  async function save() {
    if (!ok) return;
    setSaving(true);
    try {
      await api("/api/staff/closing/transfer", {
        method: "POST",
        json: { from_stall_id: from, to_stall_id: to, product_id: product, qty },
      });
      toast({ title: "ההעברה נרשמה", variant: "success" });
      setQty(1);
      setProduct("");
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const select = "h-12 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-base";
  return (
    <Card title="רישום העברה" description="זרים שעברו מדוכן לדוכן. רושמים ברגע ההעברה, או כאן אם נשכח.">
      <div className="flex flex-wrap gap-2">
        <select className={select} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="מדוכן">
          <option value="">מדוכן…</option>
          {data.stalls.map((s) => (
            <option key={s.stall.id} value={s.stall.id}>
              {s.stall.name}
            </option>
          ))}
        </select>
        <select className={select} value={to} onChange={(e) => setTo(e.target.value)} aria-label="לדוכן">
          <option value="">לדוכן…</option>
          {data.stalls
            .filter((s) => s.stall.id !== from)
            .map((s) => (
              <option key={s.stall.id} value={s.stall.id}>
                {s.stall.name}
              </option>
            ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select className={select} value={product} onChange={(e) => setProduct(e.target.value)} aria-label="זר">
          <option value="">איזה זר…</option>
          {data.products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <QtyStepper value={qty} onChange={setQty} min={1} max={500} label="כמה" />
        <Button className="h-12" onClick={() => void save()} disabled={!ok || saving || !data.ready}>
          <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />
          {saving ? "שומר…" : "רישום העברה"}
        </Button>
      </div>
      {data.transfers.length > 0 && (
        <ul className="mt-3 divide-y border-t text-sm">
          {data.transfers.map((t) => (
            <li key={t.id} className="flex justify-between gap-2 py-2">
              <span>
                {title.get(t.product_id) ?? "זר"} × {t.qty}: {stallName.get(t.from_stall_id) ?? ""} ← {stallName.get(t.to_stall_id) ?? ""}
              </span>
              <span className="text-muted-foreground">{formatTime(t.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The seller's cash minus the change put in at opening: the takings to compare with the expected cash. */
function sellerTakings(seller: SellerClose | null): number | null {
  if (!seller || seller.cash === null) return null;
  return Math.max(0, Math.round((seller.cash - (seller.openingCash ?? 0)) * 100) / 100);
}

function StallCard({ st, seller, onSaved }: { st: StallClosing; seller: SellerClose | null; onSaved: () => void }) {
  const { toast } = useToast();
  // Until the lead saves, "נתרם" starts from what the seller wrote is left (what is left is given away).
  const startDonated = useMemo(
    () =>
      Object.fromEntries(
        st.lines.map((l) => [l.product_id, !st.saved && seller ? Math.max(0, Number(seller.left[l.product_id]) || 0) : l.donated]),
      ),
    [st.lines, st.saved, seller],
  );
  const [donated, setDonated] = useState<Record<string, number>>(startDonated);
  const takings = sellerTakings(seller);
  const [cash, setCash] = useState(
    st.saved?.cash_counted !== null && st.saved?.cash_counted !== undefined ? String(st.saved.cash_counted) : takings !== null ? String(takings) : "",
  );
  const [note, setNote] = useState(st.saved?.gap_note ?? "");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Fresh numbers from the server (sales go on until closing), unless the lead is typing.
  useEffect(() => {
    if (!dirty) setDonated(startDonated);
  }, [startDonated, dirty]);

  const lines = st.lines.map((l) => {
    const d = donated[l.product_id] ?? l.donated;
    return { ...l, donated: d, gap: lineGap({ ...l, donated: d }) };
  });
  const totals = closingTotals(lines);
  const needsNote = gapNeedsNote(lines);
  const cashNum = cash.trim() === "" ? null : Number(cash);
  const cashOk = cashNum === null || (Number.isFinite(cashNum) && cashNum >= 0);
  const cashGap = cashNum === null || !cashOk ? null : Math.round((cashNum - st.cashExpected) * 100) / 100;

  async function close() {
    setSaving(true);
    try {
      await api("/api/staff/closing", {
        method: "POST",
        json: { stall_id: st.stall.id, donated, cash_counted: cashNum, gap_note: note.trim() || null },
      });
      toast({ title: `${st.stall.name}: שישי נסגר`, variant: "success" });
      setDirty(false);
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2 text-xl">
          {st.stall.name}
          {st.saved && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-sm font-medium text-emerald-800">
              <Check className="h-4 w-4" aria-hidden="true" />
              נסגר {formatTime(st.saved.closed_at)}
            </span>
          )}
        </span>
      }
      description={`${
        st.dropped
          ? `הנהג סימן "הורדתי" ב-${formatTime(st.dropped.at)}${st.dropped.by ? ` (${st.dropped.by})` : ""}`
          : 'הנהג עוד לא סימן "הורדתי": "הורד" לפי החלוקה'
      } · ${seller ? `המוכר סגר ב-${formatTime(seller.at)}` : "המוכר עוד לא סגר את הדוכן"}`}
    >
      {lines.length === 0 ? (
        <EmptyBlock text="לא היו זרים בדוכן הזה היום" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-2 text-start font-medium">זר</th>
                <th className="px-1 font-medium">הורד</th>
                <th className="px-1 font-medium">נמכר</th>
                <th className="px-1 font-medium">הזמנות</th>
                {seller && <th className="px-1 font-medium">נשאר (מוכר)</th>}
                <th className="px-1 font-medium">נתרם</th>
                <th className="px-1 font-medium">פער</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {lines.map((l) => (
                <tr key={l.product_id}>
                  <td className="py-2 font-medium">{l.title}</td>
                  <td className="px-1 text-center tabular-nums">
                    {l.dropped}
                    {(l.transfers_in > 0 || l.transfers_out > 0) && (
                      <span className="block text-xs text-muted-foreground">
                        {l.transfers_in > 0 ? `+${l.transfers_in}` : ""} {l.transfers_out > 0 ? `−${l.transfers_out}` : ""}
                      </span>
                    )}
                  </td>
                  <td className="px-1 text-center tabular-nums">{l.sold}</td>
                  <td className="px-1 text-center tabular-nums">{l.orders}</td>
                  {seller && <td className="px-1 text-center tabular-nums">{Number(seller.left[l.product_id]) || 0}</td>}
                  <td className="px-1">
                    <div className="flex justify-center">
                      <QtyStepper
                        value={l.donated}
                        onChange={(v) => {
                          setDirty(true);
                          setDonated((d) => ({ ...d, [l.product_id]: v }));
                        }}
                        min={0}
                        max={1000}
                        label={`נתרם: ${l.title}`}
                      />
                    </div>
                  </td>
                  <td className={cn("px-1 text-center font-bold tabular-nums", l.gap > 0 && "text-destructive", l.gap < 0 && "text-amber-700")}>
                    {l.gap > 0 ? `חסר ${l.gap}` : l.gap < 0 ? `+${-l.gap}` : "0"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-sm text-muted-foreground">
            הורדו {totals.dropped} · נמכרו {totals.sold} · הזמנות {totals.orders} · נתרמו {totals.donated}
            {totals.missing > 0 && <span className="text-destructive"> · חסרים {totals.missing}</span>}
            {totals.extra > 0 && <span className="text-amber-700"> · נמכרו מעבר לרשימה {totals.extra}</span>}
          </p>
        </div>
      )}

      {needsNote && (
        <label className="mt-3 block space-y-1">
          <span className="text-sm font-medium text-destructive">פער של {GAP_NEEDS_NOTE} זרים או יותר: מה קרה? (חובה)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
            className="w-full rounded-md border border-input bg-background p-2 text-base"
            placeholder="למשל: העברנו 3 למרכז ולא רשמנו"
          />
        </label>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg bg-muted p-3">
        <div>
          <p className="text-sm text-muted-foreground">מזומן צפוי</p>
          <p className="text-2xl font-bold tabular-nums">{formatILS(st.cashExpected)}</p>
        </div>
        {seller?.cash !== null && seller?.cash !== undefined && (
          <p className="col-span-2 order-last text-sm text-muted-foreground">
            המוכר ספר {formatILS(seller.cash)}
            {seller.openingCash ? ` פחות עודף פתיחה ${formatILS(seller.openingCash)}` : ""}
          </p>
        )}
        <label className="block">
          <span className="text-sm text-muted-foreground">מזומן שספרתי</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="1"
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            className="h-12 w-full rounded-md border border-input bg-background px-3 text-lg tabular-nums"
          />
        </label>
        {cashGap !== null && cashGap !== 0 && (
          <p className={cn("col-span-2 text-sm font-medium", cashGap < 0 ? "text-destructive" : "text-amber-700")}>
            {cashGap < 0 ? `חסר במזומן ${formatILS(-cashGap)}` : `יש עודף של ${formatILS(cashGap)}`}
          </p>
        )}
      </div>

      <Button
        className="mt-3 h-14 w-full text-lg"
        onClick={() => void close()}
        disabled={saving || !cashOk || (needsNote && !note.trim())}
      >
        <Check className="h-5 w-5" aria-hidden="true" />
        {saving ? "שומר…" : st.saved ? "עדכון הסגירה" : "סגירת שישי"}
      </Button>
    </Card>
  );
}
