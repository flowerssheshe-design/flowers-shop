"use client";

// "שישי בשטח" (demo boards "מנהל תפעול" 2 and "– משימות"): a card per stall
// (seller, did the driver drop, sold, left), then three actions: change the
// split, a transfer between stalls, and closing Friday (approve and fix each
// stall's numbers).

import * as React from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, CallLink, Line, Muted, Pill, Quiet, Stepper, Warn, ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { opsFetch } from "@/lib/staff/ops/client";
import { spreadTotal, type ClosingLine } from "@/lib/staff/work/closing";
import { T } from "@/lib/staff/labels";
import { useJson } from "./OpsWeek";
import { SplitTask } from "./SplitTask";

type StallClosing = {
  stall: { id: string; name: string };
  dropped: { qty: Record<string, number>; at: string; by: string | null } | null;
  lines: (ClosingLine & { title: string })[];
  totals: { dropped: number; sold: number; orders: number; donated: number; gap: number };
  needsNote: boolean;
  cashExpected: number;
  saved: { cash_counted: number | null; gap_note: string | null; closed_at: string; donated: Record<string, number> } | null;
};
type ClosingData = {
  friday: string;
  stalls: StallClosing[];
  products: { id: string; title: string }[];
  ready: boolean;
  seller?: Record<string, { left: Record<string, number>; cash: number | null; at: string; openingCash?: number | null }>;
  digital?: Record<string, number>;
};
type SupplyLite = {
  stalls: { id: string; name: string; is_open?: boolean }[];
  scheduled: Record<string, { name: string; phone?: string | null }[]>;
};

const first = (n: string) => n.split(" ")[0];
/** What should be left at the stall by the list: dropped + in − out − sold − website orders. */
const leftOf = (l: ClosingLine) => Math.max(0, l.dropped + l.transfers_in - l.transfers_out - l.sold - l.orders);

export function OpsField() {
  const closing = useJson<ClosingData>("/api/staff/closing");
  const supply = useJson<SupplyLite>("/api/staff/supply");
  const [view, setView] = React.useState<null | "split" | "transfer" | "close">(null);
  const reload = () => {
    void closing.reload();
    void supply.reload();
  };

  if (view === "split")
    return (
      <SplitTask
        onBack={() => {
          setView(null);
          reload();
        }}
      />
    );
  if (view === "transfer" && closing.data)
    return (
      <Transfer
        data={closing.data}
        onBack={() => {
          setView(null);
          reload();
        }}
      />
    );
  if (view === "close" && closing.data)
    return <CloseFriday data={closing.data} reload={reload} onBack={() => setView(null)} />;

  const d = closing.data;
  const sold = d?.stalls.reduce((a, s) => a + s.totals.sold + s.totals.orders, 0) ?? 0;
  const all = d?.stalls.reduce((a, s) => a + s.totals.dropped, 0) ?? 0;
  const openOf = new Map((supply.data?.stalls ?? []).map((s) => [s.id, s.is_open]));

  return (
    <>
      <StaffPageHeader title="שישי בשטח" sub={d ? `נמכרו ${sold} מתוך ${all}` : undefined} />
      {closing.error && <Quiet>{closing.error}</Quiet>}
      {d && (
        <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3">
          {d.stalls.map((s) => {
            const seller = supply.data?.scheduled[s.stall.id]?.[0];
            const out = s.lines.filter((l) => l.dropped > 0 && leftOf(l) === 0).map((l) => l.title);
            const left = s.lines.reduce((a, l) => a + leftOf(l), 0);
            const open = openOf.get(s.stall.id);
            return (
              <Box key={s.stall.id} className={cn(out.length > 0 && "border-[#7A3A2A]")}>
                <div className="flex items-center justify-between gap-2">
                  <b className="font-medium">{s.stall.name}</b>
                  {seller && <CallLink phone={seller.phone}>חייג ל{first(seller.name)}</CallLink>}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  {s.dropped ? <Pill tone="ok">הנהג הוריד</Pill> : <Pill>הנהג בדרך</Pill>}
                  <Muted>
                    {s.dropped || s.totals.sold > 0
                      ? `נמכרו ${s.totals.sold + s.totals.orders} · נשארו ${left}`
                      : open === false
                        ? "עוד לא נפתח"
                        : ""}
                  </Muted>
                </div>
                {out.length > 0 && <Warn className="mt-1">{out.join(", ")} נגמר</Warn>}
              </Box>
            );
          })}
          <div className="mt-2 flex flex-col gap-2 lg:col-span-2 lg:flex-row lg:flex-wrap">
            <Btn tone="outline" onClick={() => setView("split")}>
              שינוי חלוקה
            </Btn>
            <div className="flex gap-2">
              <Btn tone="outline" onClick={() => setView("transfer")}>
                העברה
              </Btn>
              <Btn onClick={() => setView("close")}>סגירת שישי</Btn>
            </div>
            <a href="/staff/supply" className="mt-1 text-center text-sm underline underline-offset-2">
              מסך הנהג: מה הגיע מהספק ופריקה
            </a>
          </div>
        </div>
      )}
    </>
  );
}

function Chips({ stalls, value, onChange, not }: { stalls: { id: string; name: string }[]; value: string; onChange: (id: string) => void; not?: string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {stalls
        .filter((s) => s.id !== not)
        .map((s) => (
          <button key={s.id} type="button" onClick={() => onChange(s.id)} aria-pressed={value === s.id} className="inline-flex min-h-11 items-center">
            <Pill tone={value === s.id ? "ink" : "grey"} className="min-h-9 px-3.5 text-sm">
              {s.name.replace(/^דוכן\s+/, "")}
            </Pill>
          </button>
        ))}
    </div>
  );
}

/** "רישום העברה": from a stall to a stall, how many of each bouquet. */
function Transfer({ data, onBack }: { data: ClosingData; onBack: () => void }) {
  const { toast } = useToast();
  const stalls = data.stalls.map((s) => s.stall);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [qty, setQty] = React.useState<Record<string, number>>({});
  const [saving, setSaving] = React.useState(false);
  const fromStall = data.stalls.find((s) => s.stall.id === from);
  const products = fromStall ? fromStall.lines.filter((l) => l.dropped + l.transfers_in > 0) : [];
  const any = Object.values(qty).some((n) => n > 0);

  async function save() {
    setSaving(true);
    try {
      await Promise.all(
        Object.entries(qty)
          .filter(([, n]) => n > 0)
          .map(([product_id, n]) => opsFetch("/api/staff/closing/transfer", { method: "POST", body: { from_stall_id: from, to_stall_id: to, product_id, qty: n } })),
      );
      toast({ title: "ההעברה נרשמה", variant: "success" });
      onBack();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <StaffPageHeader title="העברה" onBack={onBack} refresh={false} />
      <div className="flex min-h-[60vh] flex-col gap-2.5 lg:min-h-0 lg:max-w-2xl">
        <Muted>מ</Muted>
        <Chips
          stalls={stalls}
          value={from}
          onChange={(id) => {
            setFrom(id);
            setQty({});
            if (id === to) setTo("");
          }}
        />
        <Muted>ל</Muted>
        <Chips stalls={stalls} value={to} onChange={setTo} not={from} />
        {from && (
          <Box className="py-1">
            {products.length === 0 && <Muted className="py-2">אין זרים בדוכן הזה</Muted>}
            {products.map((l) => (
              <Line key={l.product_id}>
                <span>{l.title}</span>
                <Stepper label={l.title} value={qty[l.product_id] ?? 0} onChange={(n) => setQty((q) => ({ ...q, [l.product_id]: n }))} />
              </Line>
            ))}
          </Box>
        )}
        {!data.ready && <Warn>כדי לשמור העברות צריך להריץ את מיגרציה 055</Warn>}
        <div className="flex-1" />
        <Btn disabled={saving || !from || !to || !any} onClick={() => void save()}>
          {saving ? "שומר…" : "רשום העברה"}
        </Btn>
      </div>
    </>
  );
}

/** Shekels a seller handed in: the till they counted minus the change put in at opening. */
function takingsOf(seller: NonNullable<ClosingData["seller"]>[string] | undefined): number | null {
  if (!seller || seller.cash === null || seller.cash === undefined) return null;
  return Math.max(0, Math.round((seller.cash - (seller.openingCash ?? 0)) * 100) / 100);
}

/**
 * Closing Friday for all stalls together (owner, 2026-12-09): one total of
 * what was sold, the cash, Bit/PayBox and what is left per bouquet. The
 * manager fixes a total; it is saved per stall (each keeps its own numbers,
 * only the change is spread by spreadTotal).
 */
function CloseFriday({ data, reload, onBack }: { data: ClosingData; reload: () => void; onBack: () => void }) {
  const { toast } = useToast();
  const stalls = data.stalls;
  const done = stalls.filter((s) => s.saved).length;
  const sellersClosed = stalls.filter((s) => data.seller?.[s.stall.id]).length;
  const notClosed = stalls.filter((s) => !data.seller?.[s.stall.id] && !s.saved).map((s) => s.stall.name);

  // Each stall's own numbers: saved > what the seller counted > what the list says.
  const ownLeft = React.useMemo(() => {
    const m: Record<string, Record<string, number>> = {};
    for (const s of stalls) {
      const seller = data.seller?.[s.stall.id];
      m[s.stall.id] = Object.fromEntries(
        s.lines.map((l) => [l.product_id, s.saved?.donated[l.product_id] ?? seller?.left[l.product_id] ?? leftOf(l)]),
      );
    }
    return m;
  }, [stalls, data.seller]);
  const ownCash = React.useMemo(
    () => Object.fromEntries(stalls.map((s) => [s.stall.id, s.saved?.cash_counted ?? takingsOf(data.seller?.[s.stall.id]) ?? s.cashExpected])),
    [stalls, data.seller],
  );

  // One line per bouquet that was at any stall today.
  const products = React.useMemo(() => {
    const m = new Map<string, { id: string; title: string; listLeft: number; dropped: Record<string, number> }>();
    for (const s of stalls) {
      for (const l of s.lines) {
        if (l.dropped + l.transfers_in + l.sold + l.orders === 0) continue;
        const p = m.get(l.product_id) ?? { id: l.product_id, title: l.title, listLeft: 0, dropped: {} };
        p.listLeft += leftOf(l);
        p.dropped[s.stall.id] = l.dropped + l.transfers_in;
        m.set(l.product_id, p);
      }
    }
    return [...m.values()];
  }, [stalls]);

  const sumOf = (pid: string) => stalls.reduce((a, s) => a + (ownLeft[s.stall.id]?.[pid] ?? 0), 0);
  const [left, setLeft] = React.useState<Record<string, number>>(() => Object.fromEntries(products.map((p) => [p.id, sumOf(p.id)])));
  const cashOwn = Object.values(ownCash).reduce((a, b) => a + b, 0);
  const [cash, setCash] = React.useState(String(Math.round(cashOwn * 100) / 100));
  const [note, setNote] = React.useState(stalls.find((s) => s.saved?.gap_note)?.saved?.gap_note ?? "");
  const [saving, setSaving] = React.useState(false);

  const sold = stalls.reduce((a, s) => a + s.totals.sold + s.totals.orders, 0);
  const digital = stalls.reduce((a, s) => a + (data.digital?.[s.stall.id] ?? 0), 0);
  const cashExpected = stalls.reduce((a, s) => a + s.cashExpected, 0);
  const cashNum = cash.trim() === "" ? null : Number(cash);
  let missing = 0;
  let extra = 0;
  for (const p of products) {
    const d = p.listLeft - (left[p.id] ?? 0);
    if (d > 0) missing += d;
    else extra -= d;
  }
  const needsNote = missing >= 3 || extra >= 3;

  async function approve() {
    setSaving(true);
    try {
      // Spread the totals back per stall, then save each stall's closing.
      const perStall: Record<string, Record<string, number>> = Object.fromEntries(stalls.map((s) => [s.stall.id, { ...ownLeft[s.stall.id] }]));
      for (const p of products) {
        const own = Object.fromEntries(stalls.map((s) => [s.stall.id, ownLeft[s.stall.id]?.[p.id] ?? 0]));
        const spread = spreadTotal(own, left[p.id] ?? 0, p.dropped);
        for (const id of Object.keys(spread)) perStall[id][p.id] = spread[id];
      }
      const cashPer = cashNum === null ? null : spreadTotal(ownCash, cashNum);
      for (const s of stalls) {
        const l = perStall[s.stall.id];
        await opsFetch("/api/staff/closing", {
          method: "POST",
          body: { stall_id: s.stall.id, donated: l, left: l, cash_counted: cashPer ? cashPer[s.stall.id] : null,
            // A gap at one stall that the others make up (an unrecorded move) is fine in the total.
            gap_note: note.trim() || "נסגר יחד לכל הדוכנים",
          },
        });
      }
      toast({ title: "שישי נסגר", variant: "success" });
      reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const allDone = done === stalls.length && stalls.length > 0;
  return (
    <>
      <StaffPageHeader
        title="סגירת שישי"
        sub={allDone ? "כל הדוכנים נסגרו ✓" : `${sellersClosed} מתוך ${stalls.length} מוכרים סגרו`}
        onBack={onBack}
        refresh={false}
      />
      <div className="flex flex-col gap-2.5 lg:max-w-2xl">
        {notClosed.length > 0 && !allDone && <Muted>עוד לא סגרו: {notClosed.join(", ")}. אפשר לסגור גם בלעדיהם.</Muted>}
        <Box className="py-1">
          <Line>
            <span>נמכרו בכל הדוכנים</span>
            <b className="font-medium">{sold}</b>
          </Line>
          <Line>
            <span>מזומן</span>
            <span className="flex items-center gap-1 font-medium">
              ₪
              <input
                type="number"
                inputMode="decimal"
                min={0}
                value={cash}
                onChange={(e) => setCash(e.target.value)}
                aria-label="מזומן בכל הדוכנים"
                className="min-h-11 w-24 rounded-md border border-border bg-white px-1 py-1 text-center tabular-nums"
              />
            </span>
          </Line>
          {cashNum !== null && Math.abs(cashNum - cashExpected) >= 1 && (
            <Muted className="pb-1">לפי המכירות היה אמור להיות {ils(cashExpected)} במזומן</Muted>
          )}
          <Line>
            <span>ביט / פייבוקס</span>
            <b className="font-medium">{ils(digital)}</b>
          </Line>
        </Box>
        <Muted className="mt-1">נשארו בסוף היום</Muted>
        <Box className="py-1">
          {products.length === 0 && <Muted className="py-2">לא הגיעו זרים לדוכנים היום</Muted>}
          {products.map((p) => (
            <Line key={p.id}>
              <span>{p.title}</span>
              <Stepper
                label={`נשארו ${p.title}`}
                value={left[p.id] ?? 0}
                warn={(left[p.id] ?? 0) !== p.listLeft}
                onChange={(n) => setLeft((c) => ({ ...c, [p.id]: n }))}
              />
            </Line>
          ))}
        </Box>
        {needsNote && (
          <>
            <Warn>{missing >= 3 ? `חסרים ${missing} זרים לעומת מה שאמור להישאר` : `נשארו ${extra} זרים יותר ממה שאמור להישאר`}. מה קרה?</Warn>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="הסבר קצר"
              aria-label="הסבר לפער"
              className="min-h-11 w-full rounded-[10px] border border-border bg-white px-3"
            />
          </>
        )}
        {!data.ready && <Warn>השמירה עוד לא פעילה: צריך להריץ עדכון במסד הנתונים (מיגרציה 055).</Warn>}
        <Btn disabled={saving || !data.ready || stalls.length === 0 || (needsNote && !note.trim())} onClick={() => void approve()}>
          {saving ? "שומר…" : allDone ? "שמור תיקון" : "אשר וסגור את שישי"}
        </Btn>
      </div>
    </>
  );
}
