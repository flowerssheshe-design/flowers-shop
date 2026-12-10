"use client";

// "הזמנה מהספק" (owners only; docs/stock-plan.md 5.2, screen approved
// 2026-12-09). Per bouquet: the pre-orders, a number and "כולל הזמנות"
// (checked = a fixed X; unchecked = the website + X), and "להזמין". The
// number and the box stay for the next weeks until changed. At the bottom
// "העתק לוואטסאפ" and "נשלח לספק", which sets the stock (fallback: the
// supplier-order time). "להזמין" stays editable always: after the send, after
// the lock and after Friday; a fix moves the website stock and the Thursday
// split. What arrived is the driver's screen; prices and paying the supplier
// are on the owner's money page.

import * as React from "react";
import { usePreloaded } from "@/components/staff/Preload";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Pill, Quiet, Stepper, Warn } from "@/components/staff/ui/kit";
import { opsFetch } from "@/lib/staff/ops/client";
import { finalQtyFor, type OrderMode } from "@/lib/staff/owner/supplier";
import { T } from "@/lib/staff/labels";

type StateLine = { product_id: string; title: string; preorder_qty: number; mode: OrderMode; extra_qty: number; final_qty: number };
type SupplierState = {
  week: { weekStart: string; weekEnd: string; supplierOrderAt: string };
  supplierOrderedAt: string | null;
  lines: StateLine[];
  message: string;
};
type WeekLine = { product_id: string; title: string; ordered: number; preorder: number; mode: OrderMode; qty: number };
type WeekData = {
  weekStart: string;
  friday: string;
  isCurrent: boolean;
  sent: boolean;
  note: string;
  ready061: boolean;
  lines: WeekLine[];
};
type PastWeek = { weekStart: string; friday: string; sent: boolean; ordered: number };

/** One bouquet's row as the table shows it. */
type Row = { product_id: string; title: string; preorder: number };
type Rule = { mode: OrderMode; qty: number };
type Draft = Record<string, Rule>;
type LineBody = { product_id: string; mode: OrderMode; extra_qty: number };

const short = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
};
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
function lockLabel(iso: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", weekday: "short" }).format(d);
  const idx = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(day);
  const time = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${DAYS[idx] ?? ""} ${time}`;
}
function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function draftOf(st: SupplierState): Draft {
  return Object.fromEntries(st.lines.map((l) => [l.product_id, { mode: l.mode, qty: l.extra_qty }]));
}
const sameRule = (a: Rule | undefined, b: Rule) => a === undefined || (a.mode === b.mode && a.qty === b.qty);
const finalOf = (r: Row, d: Rule | undefined) => finalQtyFor(d?.mode ?? "extra", d?.qty ?? 0, r.preorder);

export function SupplierDesk() {
  const [view, setView] = React.useState<{ kind: "now" } | { kind: "past" } | { kind: "week"; week: string }>({ kind: "now" });
  const toNow = React.useCallback(() => setView({ kind: "now" }), []);
  if (view.kind === "past") return <PastWeeks onBack={toNow} onOpen={(w) => setView({ kind: "week", week: w })} />;
  if (view.kind === "week") return <PastWeekOrder week={view.week} onBack={() => setView({ kind: "past" })} onCurrent={toNow} />;
  return <ThisWeek onPast={() => setView({ kind: "past" })} />;
}

/** The table of the approved screen: pre-orders, the number, "כולל הזמנות", "להזמין". */
function OrderTable({ rows, draft, setDraft }: { rows: Row[]; draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>> }) {
  const total = rows.reduce((a, r) => a + finalOf(r, draft[r.product_id]), 0);
  return (
    <>
      <div className="flex items-center justify-between px-1">
        <span>סה&quot;כ להזמין</span>
        <b className="text-lg font-medium">{total} זרים</b>
      </div>
      <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3">
        {rows.map((r) => {
          const d = draft[r.product_id] ?? { mode: "extra" as const, qty: 0 };
          const set = (next: Partial<Rule>) => setDraft((x) => ({ ...x, [r.product_id]: { ...d, ...next } }));
          const fixed = d.mode === "total";
          return (
            <Box key={r.product_id}>
              <div className="flex items-center justify-between gap-2">
                <b className="font-medium">{r.title}</b>
                <Muted>הזמנות מראש: {r.preorder}</Muted>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex items-center gap-1">
                  {!fixed && <Muted>{r.preorder} +</Muted>}
                  <Stepper label={`כמות ${r.title}`} value={d.qty} onChange={(n) => set({ qty: n })} />
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px]">
                  <input
                    type="checkbox"
                    checked={fixed}
                    onChange={(e) => set({ mode: e.target.checked ? "total" : "extra" })}
                    className="h-5 w-5 accent-[#1E2934]"
                  />
                  כולל הזמנות
                </label>
              </div>
              <div className="mt-1.5 flex items-center justify-end gap-1">
                להזמין <b className="text-lg font-medium tabular-nums">{finalOf(r, d)}</b>
              </div>
              {fixed && r.preorder > d.qty && (
                <Warn className="mt-1">
                  יש {r.preorder} הזמנות מראש, יותר מ-{d.qty}: מזמינים לפחות {r.preorder}
                </Warn>
              )}
            </Box>
          );
        })}
      </div>
    </>
  );
}

function ThisWeek({ onPast }: { onPast: () => void }) {
  const { toast } = useToast();
  // Both usually come with the page: then nothing is fetched at first.
  const preS = usePreloaded<SupplierState>("/api/staff/supplier");
  const preW = usePreloaded<WeekData>("/api/staff/supplier/weeks?week=current");
  const both = React.useMemo(() => (preS && preW ? { st: preS.data, wk: preW.data } : null), [preS, preW]);
  const [s, setS] = React.useState<SupplierState | null>(both?.st ?? null);
  const [w, setW] = React.useState<WeekData | null>(both?.wk ?? null);
  const [error, setError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft>(() => (both ? draftOf(both.st) : {}));
  const [note, setNote] = React.useState(both?.wk.note ?? "");
  const [busy, setBusy] = React.useState(false);
  const firstDone = React.useRef(false);

  const load = React.useCallback(async () => {
    try {
      const [st, wk] = await Promise.all([
        opsFetch<SupplierState>("/api/staff/supplier"),
        opsFetch<WeekData>("/api/staff/supplier/weeks?week=current"),
      ]);
      setS(st);
      setDraft(draftOf(st));
      setW(wk);
      setNote(wk.note);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : T.loadError);
    }
  }, []);
  React.useEffect(() => {
    if (!firstDone.current) {
      firstDone.current = true;
      preS?.take();
      preW?.take();
      if (both && preS?.fresh !== false && preW?.fresh !== false) return;
    }
    void load();
  }, [load, both, preS, preW]);

  if (error) return <Quiet>{error}</Quiet>;
  if (!s || !w) return <Quiet>טוען…</Quiet>;

  const sent = Boolean(s.supplierOrderedAt);
  const rows: Row[] = s.lines.map((l) => ({ product_id: l.product_id, title: l.title, preorder: l.preorder_qty }));
  const body: LineBody[] = s.lines.map((l) => {
    const d = draft[l.product_id] ?? { mode: l.mode, qty: l.extra_qty };
    return { product_id: l.product_id, mode: d.mode, extra_qty: d.qty };
  });
  const changedIds = new Set(s.lines.filter((l) => !sameRule(draft[l.product_id], { mode: l.mode, qty: l.extra_qty })).map((l) => l.product_id));
  const changedBody = body.filter((b) => changedIds.has(b.product_id));
  const dirty = changedIds.size > 0 || note !== w.note;

  /** Each bouquet's rule stays for the next weeks until it is changed; the note is the week's. */
  async function keepRulesAndNote(lines: LineBody[]) {
    if (!s || !w) return;
    await Promise.all([
      lines.length > 0
        ? opsFetch("/api/staff/supplier/defaults", {
            method: "PATCH",
            body: { items: lines.map((b) => ({ product_id: b.product_id, default_order_qty: b.extra_qty, order_mode: b.mode })) },
          })
        : null,
      note !== w.note && w.ready061
        ? opsFetch("/api/staff/supplier/weeks", { method: "PATCH", body: { week: s.week.weekStart, note } }).then(() => setW({ ...w, note }))
        : null,
    ]);
  }

  /** Saves the table. Before the send: the week's list; after: a fix that moves the stock. */
  async function save(): Promise<SupplierState | null> {
    if (!s) return null;
    setBusy(true);
    try {
      const next = sent
        ? changedBody.length > 0
          ? await opsFetch<SupplierState>("/api/staff/supplier", { method: "PATCH", body: { fixes: changedBody } })
          : s
        : await opsFetch<SupplierState>("/api/staff/supplier", { method: "PUT", body: { lines: body } });
      await keepRulesAndNote(sent ? changedBody : body);
      setS(next);
      setDraft(draftOf(next));
      return next;
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function sendOrder() {
    setBusy(true);
    try {
      const next = await opsFetch<SupplierState>("/api/staff/supplier", { method: "POST", body: { action: "send", lines: body } });
      await keepRulesAndNote(body);
      setS(next);
      setDraft(draftOf(next));
      toast({ title: "סומן כנשלח לספק. המלאי באתר נקבע לפי ההזמנה.", variant: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    const fresh = dirty ? await save() : s;
    if (!fresh) return;
    // The note goes before the thanks.
    const thanks = "תודה רבה!";
    const tail = note.trim() ? `\n${note.trim()}\n\n${thanks}` : `\n${thanks}`;
    const msg = (fresh.message ?? "").replace(new RegExp(`\\n${thanks}$`), tail);
    try {
      await navigator.clipboard.writeText(msg);
      toast({ title: "ההזמנה הועתקה. הדביקו בוואטסאפ לספק.", variant: "success" });
    } catch {
      toast({ title: "לא הצלחנו להעתיק", variant: "error" });
    }
  }

  const saveNow = () => void save().then((ok) => ok && toast({ title: "נשמר", variant: "success" }));

  return (
    <>
      <StaffPageHeader
        title="הזמנה לספק"
        sub={`לשישי ${short(addDaysIso(s.week.weekStart, 5))}${sent ? "" : ` · ננעלת לבד ב${lockLabel(s.week.supplierOrderAt)}`}`}
        actions={
          <div className="flex items-center gap-3">
            {sent && <Pill tone="ok">נשלחה ✓</Pill>}
            <button type="button" onClick={onPast} className="min-h-11 text-sm underline underline-offset-2">
              הזמנות קודמות
            </button>
          </div>
        }
      />
      <div className="flex flex-col gap-2.5">
        {sent && <Muted className="px-1">אפשר לשנות גם עכשיו. שינוי מעדכן את המלאי באתר ואת החלוקה לדוכנים.</Muted>}
        <OrderTable rows={rows} draft={draft} setDraft={setDraft} />
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="הערה לספק…"
          aria-label="הערה לספק"
          rows={2}
          disabled={!w.ready061}
          className="w-full rounded-xl border border-border bg-card px-3.5 py-3 text-[15px] outline-none focus:border-[#1E2934]"
        />
        {!w.ready061 && <Muted>כדי לשמור הערה לספק צריך להריץ את מיגרציה 061</Muted>}
        <div className="flex flex-wrap gap-2">
          <Btn tone="outline" disabled={busy} onClick={() => void copy()}>
            העתק לוואטסאפ
          </Btn>
          {sent ? (
            <Btn disabled={busy || !dirty} onClick={saveNow}>
              {busy ? "שומר…" : "שמור שינויים"}
            </Btn>
          ) : (
            <Btn disabled={busy} onClick={() => void sendOrder()}>
              נשלח לספק
            </Btn>
          )}
        </div>
        {!sent && dirty && (
          <button type="button" disabled={busy} onClick={saveNow} className="min-h-11 self-start text-sm underline underline-offset-2">
            שמור בלי לשלוח
          </button>
        )}
      </div>
    </>
  );
}

/** A past week's order: the same table, still editable (a closed week's stock doesn't move). */
function PastWeekOrder({ week, onBack, onCurrent }: { week: string; onBack: () => void; onCurrent: () => void }) {
  const { toast } = useToast();
  const [w, setW] = React.useState<WeekData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft>({});
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const d = await opsFetch<WeekData>(`/api/staff/supplier/weeks?week=${week}`);
      // This week is edited on the main screen (its changes move the stock).
      if (d.isCurrent) return onCurrent();
      setW(d);
      setDraft(Object.fromEntries(d.lines.map((l) => [l.product_id, { mode: l.mode, qty: l.qty }])));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : T.loadError);
    }
  }, [week, onCurrent]);
  React.useEffect(() => {
    void load();
  }, [load]);

  const changed = w ? w.lines.filter((l) => !sameRule(draft[l.product_id], { mode: l.mode, qty: l.qty })) : [];

  async function save() {
    if (!w) return;
    setBusy(true);
    try {
      await opsFetch("/api/staff/supplier/weeks", {
        method: "PATCH",
        body: {
          week: w.weekStart,
          lines: changed.map((l) => ({ product_id: l.product_id, mode: draft[l.product_id].mode, extra_qty: draft[l.product_id].qty })),
        },
      });
      toast({ title: "נשמר", variant: "success" });
      await load();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <StaffPageHeader
        title="הזמנה לספק"
        sub={w ? `לשישי ${short(w.friday)}` : undefined}
        onBack={onBack}
        refresh={false}
        actions={w?.sent ? <Pill tone="ok">נשלחה ✓</Pill> : undefined}
      />
      {error && <Quiet>{error}</Quiet>}
      {!w && !error && <Quiet>טוען…</Quiet>}
      {w && (
        <div className="flex flex-col gap-2.5">
          {w.lines.length === 0 ? (
            <Quiet>לא נשמרה הזמנה לשבוע הזה</Quiet>
          ) : (
            <OrderTable rows={w.lines.map((l) => ({ product_id: l.product_id, title: l.title, preorder: l.preorder }))} draft={draft} setDraft={setDraft} />
          )}
          <Muted className="px-1">שבוע שעבר: השינוי נרשם בהזמנה, והמלאי באתר לא זז.</Muted>
          <Btn disabled={busy || changed.length === 0} onClick={() => void save()}>
            {busy ? "שומר…" : "שמור שינויים"}
          </Btn>
        </div>
      )}
    </>
  );
}

function PastWeeks({ onBack, onOpen }: { onBack: () => void; onOpen: (week: string) => void }) {
  const [data, setData] = React.useState<{ weeks: PastWeek[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    opsFetch<{ weeks: PastWeek[] }>("/api/staff/supplier/weeks")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : T.loadError));
  }, []);
  return (
    <>
      <StaffPageHeader title="הזמנות קודמות" onBack={onBack} refresh={false} />
      {error && <Quiet>{error}</Quiet>}
      {data && (
        <Box className="py-1">
          {data.weeks.length === 0 && <Muted className="py-3 text-center">אין עדיין הזמנות</Muted>}
          {data.weeks.map((w) => (
            <Line key={w.weekStart}>
              <div>
                <div>שישי {short(w.friday)}</div>
                <Muted>
                  {w.ordered} זרים · {w.sent ? "נשלחה" : "עוד לא נשלחה"}
                </Muted>
              </div>
              <button type="button" onClick={() => onOpen(w.weekStart)} className="min-h-11 px-2 text-sm underline underline-offset-2">
                עריכה
              </button>
            </Line>
          ))}
        </Box>
      )}
    </>
  );
}
