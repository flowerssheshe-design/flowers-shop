"use client";

// The ops manager's Friday (owner, 2026-12-28): one page in the order of the
// day. The steps are a list on the right, and the one that was tapped fills the
// middle (owner, 2026-12-29): only one step is ever on the page. Everything saves by itself; only finishing a step, a customer's
// money, and approving the day are a tap of their own.

import * as React from "react";
import { MessageCircle, Phone, Plus } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Muted, Quiet, Segmented, Stepper, Warn, ils } from "@/components/staff/ui/kit";
import { OpenRow } from "@/components/staff/ui/OpenRow";
import { MoneyField, SaveNote, plainField, useAutosave } from "@/components/staff/ui/autosave";
import { UndoBar, useUndo } from "@/components/staff/ui/UndoBar";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime, useStaffData } from "@/lib/staff/work/client";
import {
  STEPS,
  countedLate,
  currentStep,
  dayStart,
  isPaidAhead,
  minutesToClose,
  missingText,
  ordersAt,
  splitNote,
  takeOff,
  takingsOf,
  type DeskOrder,
  type MissingOrder,
  type StepKey,
} from "@/lib/staff/work/friday";
import { expectedLeft } from "@/lib/staff/work/closing";
import { telLink, whatsappLink } from "@/lib/staff/work/links";
import { useNow } from "@/lib/staff/work/use-now";
import type { Desk } from "@/lib/staff/work/friday-server";
import { OpsOrders } from "./OpsOrders";
import { SplitFoot, SplitLines, useSplitDraft } from "./SplitEditor";

const DESK_URL = "/api/staff/closing/friday";
const send = (json: unknown) => api<{ ok: true; short?: number; refund?: number | null; already?: boolean }>(DESK_URL, { method: "POST", json });
const first = (n: string) => n.split(" ")[0];
const dayText = (iso: string) => iso.slice(8, 10).replace(/^0/, "") + "." + iso.slice(5, 7).replace(/^0/, "");

const TITLES: Record<StepKey, string> = {
  arrivals: "לספור כמה הגיע",
  orders: "הזמנות שחסר להן זר",
  split: "לחלק זרים לדוכנים",
  deliver: "לעקוב אחרי ההזמנות",
  live: "לעקוב אחרי הדוכנים",
  summary: "לסכם את היום",
};
/** The same step in one word, for the narrow list on a phone. */
const SHORT: Record<StepKey, string> = {
  arrivals: "ספירה",
  orders: "חסרים",
  split: "חלוקה",
  deliver: "הזמנות",
  live: "דוכנים",
  summary: "סיכום",
};

export function OpsField() {
  const { data, error, reload } = useStaffData<Desk>(DESK_URL, 30_000);
  if (!data) {
    return (
      <>
        <StaffPageHeader title="יום שישי" />
        <Quiet>
          {error ?? "טוען…"}
          {error && (
            <Btn tone="outline" small className="mx-auto mt-3" onClick={() => void reload()}>
              לנסות שוב
            </Btn>
          )}
        </Quiet>
      </>
    );
  }
  return <FridayDesk data={data} reload={() => void reload(true)} />;
}

type StepProps = { data: Desk; reload: () => void; undo: ReturnType<typeof useUndo>; next: () => void };

// A stall that was closed and opened again is open.
const isClosed = (s: Desk["stalls"][number]) => !s.is_open && (s.closed_at !== null || s.opened_at !== null);

export function FridayDesk({ data, reload }: { data: Desk; reload: () => void }) {
  const undo = useUndo();
  const missing = data.missing.reduce((n, m) => n + m.short, 0);
  const approved = data.closing.stalls.length > 0 && data.closing.stalls.every((s) => s.saved);
  const closed = data.stalls.filter(isClosed).length;
  const allClosed = data.stalls.length > 0 && closed === data.stalls.length;
  const undelivered = data.orders.filter((o) => o.state !== "done").length;
  const done: Record<StepKey, boolean> = {
    arrivals: data.arrivals.done,
    orders: data.arrivals.done && missing === 0,
    split: data.split.done || approved,
    // Once the stalls are closed the day goes on to its summary; what's left is marked in red.
    deliver: undelivered === 0 || approved || allClosed,
    live: approved || allClosed,
    summary: approved,
  };
  // The step of the moment shows by itself, until another one is tapped. Before Friday nothing is pressing.
  const auto = data.phase === "before" ? null : currentStep(done);
  const [picked, setPicked] = React.useState<StepKey | null>(null);
  const open = picked ?? auto ?? (data.phase === "before" ? STEPS[0] : "summary");
  const top = React.useRef<HTMLDivElement>(null);
  const show = (k: StepKey | null) => {
    setPicked(k);
    // A new step starts from its heading, also when the last one was scrolled down.
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView();
  };
  const next = () => {
    show(null);
    reload();
  };

  const day = dayStart(data.closing.stalls, data.closing.seller);
  const sold = data.closing.stalls.reduce((n, s) => n + s.totals.sold, 0);
  const came = data.arrivals.lines.reduce((n, l) => n + l.qty, 0);
  const planned = data.arrivals.lines.reduce((n, l) => n + l.ordered, 0);
  const free = data.split.products.reduce((n, p) => n + Math.max(0, p.undistributed), 0);

  // Bouquets that came after the split was finished wait outside the stalls: that is not done.
  const waiting = data.split.done && !approved && free > 0;
  const left: Partial<Record<StepKey, boolean>> = { split: waiting, deliver: undelivered > 0 && (allClosed || approved) };

  const result: Record<StepKey, React.ReactNode> = {
    arrivals: data.arrivals.done ? `הגיעו ${came}` : planned > 0 ? `הוזמנו ${planned}` : "",
    orders: missing > 0 ? <span className="font-medium text-attention-ink">חסרים {missing}</span> : data.handled > 0 ? `${data.handled} טופלו` : data.arrivals.done ? "אין חסרים" : "",
    split: waiting ? <span className="font-medium text-attention-ink">{free} לא חולקו</span> : free > 0 ? `נשארו ${free}` : data.split.lockedAt ? "הכל חולק" : "",
    deliver:
      data.orders.length === 0 ? (
        "אין הזמנות"
      ) : left.deliver ? (
        <span className="font-medium text-attention-ink">{undelivered} לא הגיעו</span>
      ) : (
        `${data.orders.length - undelivered} מתוך ${data.orders.length}`
      ),
    live: sold > 0 ? `${sold} נמכרו` : "",
    summary: approved ? `${ils(day.cash)}` : "",
  };

  const at = STEPS.indexOf(open);
  const after = STEPS[at + 1];
  const ok = done[open] && !left[open];
  const props: StepProps = { data, reload, undo, next };

  return (
    <>
      <StaffPageHeader title={`יום שישי ${dayText(data.friday)}`} />
      <div>
        <div ref={top} className="-ms-2 grid scroll-mt-3 grid-cols-[3.75rem_minmax(0,1fr)] items-start gap-2.5 md:ms-0 md:grid-cols-[16rem_minmax(0,1fr)] md:gap-6 lg:scroll-mt-20">
          <nav aria-label="שלבי היום" className="sticky top-3 lg:top-20">
            <ol className="space-y-1">
              {STEPS.map((k, i) => {
                const good = done[k] && !left[k];
                const on = open === k;
                return (
                  <li key={k}>
                    <button
                      type="button"
                      aria-current={on ? "step" : undefined}
                      onClick={() => show(k)}
                      className={cn(
                        "flex w-full flex-col items-center gap-1 rounded-xl px-0.5 py-2 text-center transition md:min-h-14 md:flex-row md:gap-3 md:px-3 md:text-start",
                        on ? "bg-secondary font-medium" : "hover:bg-secondary/50 active:bg-secondary/50",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm tabular-nums",
                          left[k]
                            ? "bg-attention-soft text-attention-ink"
                            : good
                              ? "bg-success-soft text-success"
                              : k === auto
                                ? "bg-primary text-white"
                                : "border border-border bg-card text-foreground/80",
                        )}
                      >
                        {good ? "✓" : left[k] ? "!" : i + 1}
                      </span>
                      <span aria-hidden="true" className="text-[13px] leading-tight md:hidden">
                        {SHORT[k]}
                      </span>
                      <span className="sr-only min-w-0 md:not-sr-only md:flex-1">
                        <span className="block">{TITLES[k]}</span>
                        <span className="block truncate text-sm font-normal text-muted-foreground">{result[k]}</span>
                      </span>
                      {good && <span className="sr-only">בוצע</span>}
                      {k === auto && <span className={cn("text-xs font-medium text-primary", on && "sr-only")}>עכשיו</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
          <Box role="region" aria-labelledby="friday-step" className="min-w-0 md:px-6 md:py-5">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 id="friday-step" className="text-xl font-medium">
                {TITLES[open]}
              </h2>
              {result[open] && <span className="text-sm text-muted-foreground">{result[open]}</span>}
            </div>
            {open === "arrivals" && <Arrivals {...props} />}
            {open === "orders" && <Missing {...props} />}
            {open === "split" && <Split {...props} />}
            {open === "deliver" && <OpsOrders orders={data.orders} courier={data.courier} stalls={data.stalls} />}
            {open === "live" && <Live {...props} />}
            {open === "summary" && <Summary {...props} key={data.friday} />}
            {after && (ok || open === "deliver" || open === "live" || data.phase === "before") && (
              <div className="mt-4 border-t border-line pt-3">
                <Btn tone="outline" onClick={() => show(after)}>
                  לשלב הבא
                </Btn>
              </div>
            )}
          </Box>
        </div>
      </div>
      <UndoBar state={undo} />
    </>
  );
}

/** A tap that is waiting for the server: one at a time, and a failure says why. */
function useTap() {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const running = React.useRef(false);
  async function tap(id: string, fn: () => Promise<unknown>): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(id);
    try {
      await fn();
      return true;
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
      return false;
    } finally {
      running.current = false;
      setBusy(null);
    }
  }
  return { busy, tap };
}

// ---------- 1. What came ----------

function Arrivals({ data, reload, undo, next }: StepProps) {
  const { busy, tap } = useTap();
  const [adding, setAdding] = React.useState(false);
  const [extra, setExtra] = React.useState<{ id: string; title: string }[]>([]);
  if (!data.supplierOrdered) return <Muted>ההזמנה מהספק עוד לא סומנה כנשלחה, אז אין מה לספור.</Muted>;
  const lines = [
    ...data.arrivals.lines,
    ...extra.filter((x) => !data.arrivals.lines.some((l) => l.product_id === x.id)).map((x) => ({ product_id: x.id, title: x.title, ordered: 0, qty: 0, short: 0 })),
  ];
  const others = data.arrivals.products.filter((p) => !lines.some((l) => l.product_id === p.id));
  return (
    <>
      {lines.map((l) => (
        <ArrivalLine key={l.product_id} line={l} reload={reload} undo={undo} />
      ))}
      <div className="flex items-center gap-2 border-t border-line">
        {others.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              const p = others.find((x) => x.id === e.target.value);
              if (p) setExtra((x) => [...x, p]);
            }}
            aria-label="הגיע זר שלא הזמנו"
            className="min-h-12 min-w-0 flex-1 bg-transparent text-base text-muted-foreground outline-none focus-visible:underline"
          >
            <option value="">+ הגיע זר אחר</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        )}
        <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className="inline-flex min-h-12 shrink-0 items-center gap-1 text-base">
          <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
          זר חדש
        </button>
      </div>
      {adding && (
        <NewBouquet
          onDone={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
      {!data.arrivals.done && data.phase !== "before" && (
        <Btn
          className="mt-2"
          disabled={busy !== null}
          onClick={async () => {
            if (await tap("done", () => send({ do: "step", step: "arrivals", done: true }))) next();
          }}
        >
          {busy ? "שומר…" : "סיימתי לספור"}
        </Btn>
      )}
    </>
  );
}

/** A bouquet that is not in the system: its name, what a customer pays, how many came. */
function NewBouquet({ onDone }: { onDone: () => void }) {
  const { toast } = useToast();
  const { busy, tap } = useTap();
  const [title, setTitle] = React.useState("");
  const [price, setPrice] = React.useState<number | null>(null);
  const [qty, setQty] = React.useState(1);
  const name = title.trim();
  const ready = name.length >= 2 && price !== null && price > 0 && qty > 0;
  return (
    <form
      aria-label="זר חדש"
      className="flex flex-col gap-1 rounded-xl bg-secondary/50 px-3 py-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready || !(await tap("new", () => send({ do: "new", title: name, price, qty })))) return;
        toast({ title: `${name} נוסף ✓`, variant: "success" });
        onDone();
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={60}
        aria-label="שם הזר"
        placeholder="שם הזר"
        className="h-12 w-full border-b border-input bg-transparent text-base outline-none placeholder:text-muted-foreground focus:border-primary"
      />
      <div className="flex min-h-[52px] items-center justify-between gap-2">
        <span>מחיר ללקוח</span>
        <MoneyField label="מחיר ללקוח" field={plainField(price, setPrice)} />
      </div>
      <div className="flex min-h-[52px] items-center justify-between gap-2">
        <span>כמה הגיעו</span>
        <Stepper label="כמה הגיעו מהזר החדש" value={qty} min={1} max={10_000} onChange={setQty} />
      </div>
      <Btn type="submit" disabled={!ready || busy !== null}>
        {busy ? "מוסיף…" : "להוסיף"}
      </Btn>
      <Muted className="text-center text-[13px]">נמכר בדוכנים בלבד, לא באתר</Muted>
    </form>
  );
}

function ArrivalLine({ line, reload, undo }: { line: Desk["arrivals"]["lines"][number]; reload: () => void; undo: StepProps["undo"] }) {
  const field = useAutosave<number>({
    value: line.qty,
    save: (qty) => send({ do: "count", product_id: line.product_id, qty }),
    onSaved: reload,
    undo,
    undoText: (n) => `נשמר ✓ ${line.title}: ${n}`,
  });
  const off = field.value !== line.ordered;
  return (
    <div className="border-t border-line first:border-t-0">
      <div className="flex min-h-[52px] items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate">{line.title}</span>
          {off && <span className="block text-sm text-muted-foreground">{line.ordered > 0 ? `הוזמנו ${line.ordered}` : "לא הוזמן"}</span>}
        </span>
        <Stepper label={`כמה הגיעו: ${line.title}`} value={field.value} warn={off && line.ordered > 0} max={10_000} onChange={(n) => field.set(n)} />
      </div>
      {field.status === "error" && <SaveNote field={field} className="pb-1" />}
      {line.short > 0 && field.status !== "error" && <Warn className="pb-2">ללקוחות חסרים {line.short}. מטפלים בזה בשלב הבא.</Warn>}
    </div>
  );
}

// ---------- 2. Orders that can't be filled ----------

function Missing({ data, reload, next }: StepProps) {
  const [open, setOpen] = React.useState<string | null>(null);
  const [all, setAll] = React.useState<string | null>(null);
  if (data.missing.length === 0) {
    return <Muted>{data.arrivals.done ? "אין הזמנות שחסר להן זר." : "כשמסיימים לספור, כאן יופיעו הזמנות שחסר להן זר."}</Muted>;
  }
  const swaps = data.split.products.filter((p) => p.live > 0).map((p) => ({ id: p.id, title: p.title, live: p.live }));
  return (
    <>
      {data.missing.map((m) => {
        const shown = all === m.product_id ? [...m.call, ...m.rest] : m.call;
        return (
          <section key={m.product_id} aria-label={m.title}>
            <h3 className="flex items-baseline justify-between gap-2 pt-2 text-sm text-muted-foreground">
              <span className="min-w-0 truncate">{m.title}</span>
              <span className="shrink-0 font-medium text-attention-ink">חסרים {m.short}</span>
            </h3>
            {shown.map((o) => (
              <MissingRow
                key={o.id}
                order={o}
                product={m}
                swaps={swaps.filter((s) => s.id !== m.product_id)}
                open={open === o.id + m.product_id}
                onToggle={() => setOpen(open === o.id + m.product_id ? null : o.id + m.product_id)}
                onDone={() => {
                  setOpen(null);
                  // The last one: on to the next step.
                  if (data.missing.length === 1 && m.short <= o.qty) next();
                  else reload();
                }}
              />
            ))}
            {shown.length === 0 && <Muted className="py-2">לא נמצאה הזמנה עם הזר הזה. בדקו את הספירה.</Muted>}
            {m.rest.length > 0 && (
              <button type="button" onClick={() => setAll(all === m.product_id ? null : m.product_id)} className="min-h-11 text-sm underline underline-offset-2">
                {all === m.product_id ? "רק מי שהזמינו אחרונים" : `לבחור לקוח אחר (${m.rest.length})`}
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}

const PAY: Record<string, string> = { bit: "ביט", paybox: "פייבוקס", cash: "מזומן" };
const ICON = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-black/5";

function MissingRow({
  order: o,
  product,
  swaps,
  open,
  onToggle,
  onDone,
}: {
  order: MissingOrder;
  product: { product_id: string; title: string; short: number };
  swaps: { id: string; title: string; live: number }[];
  open: boolean;
  onToggle: () => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const { busy, tap } = useTap();
  const [mode, setMode] = React.useState<null | "refund" | "swap">(null);
  // Only what is missing: an order of 3 with 1 missing keeps its other 2.
  const n = Math.min(o.qty, product.short);
  const paid = isPaidAhead(o);
  const { amount, whole } = takeOff({ items: o.items, total_amount: o.total_amount }, product.product_id, n);
  const wa = whatsappLink(o.customer_phone, missingText(o.customer_name, product.title));
  const name = first(o.customer_name);
  const can = swaps.filter((s) => s.live >= n);

  async function fix(action: "refund" | "swap", to?: { id: string; title: string }) {
    let already = false;
    const ok = await tap(to?.id ?? action, async () => {
      const res = await send({ do: "fix", order_id: o.id, product_id: product.product_id, had: o.qty, qty: n, action, to_id: to?.id });
      already = res.already === true;
    });
    if (!ok) return;
    toast({ title: already ? "ההזמנה כבר טופלה" : to ? `${name}: ${to.title} במקום ${product.title} ✓` : `${name}: טופל ✓`, variant: "success" });
    setMode(null);
    onDone();
  }

  return (
    <OpenRow
      title={o.customer_name}
      sub={o.stall_name ? `${o.delivery ? "משלוח" : "איסוף"} · ${o.stall_name}` : o.delivery ? "משלוח" : undefined}
      end={n < o.qty ? `${n} מתוך ${o.qty}` : n > 1 ? `${n} זרים` : undefined}
      open={open}
      onToggle={onToggle}
      className="border-b-0 border-t border-line"
      actions={
        <>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`וואטסאפ ל${name}`} className={ICON}>
              <MessageCircle className="h-[18px] w-[18px]" aria-hidden="true" />
            </a>
          )}
          {o.customer_phone && (
            <a href={telLink(o.customer_phone)} aria-label={`להתקשר ל${name}`} className={ICON}>
              <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
            </a>
          )}
        </>
      }
    >
      <p className="text-sm text-muted-foreground">
        {o.items.map((it) => `${it.qty > 1 ? `${it.qty} ` : ""}${it.title}`).join(", ")}
        {" · "}
        {ils(o.total_amount)}
        {paid ? ` שולם ב${PAY[o.payment_method ?? ""]}` : o.status === "approved" ? " משלמים באיסוף" : " עוד לא שולם"}
      </p>
      {mode === null && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn tone="outline" className="text-[15px]" onClick={() => setMode("swap")}>
            הוחלף בזר אחר
          </Btn>
          <Btn tone="outline" className="text-[15px]" onClick={() => setMode("refund")}>
            {paid ? "הוחזר כסף" : "ויתר על הזר"}
          </Btn>
        </div>
      )}
      {mode === "refund" && (
        <div className="mt-2">
          <p>
            {paid ? (
              <>
                להחזיר ל{name} <b className="text-lg font-medium">{ils(amount)}</b> ב{PAY[o.payment_method ?? ""]}, ואז לסמן.
              </>
            ) : (
              "הלקוח עוד לא שילם, אין כסף להחזיר."
            )}{" "}
            {whole ? "ההזמנה תתבטל." : "שאר ההזמנה נשארת."}
          </p>
          <div className="mt-2 flex gap-2">
            <Btn disabled={busy !== null} onClick={() => void fix("refund")}>
              {busy ? "שומר…" : paid ? `החזרתי ${ils(amount)}` : "כן, לסמן"}
            </Btn>
            <Btn tone="outline" small disabled={busy !== null} onClick={() => setMode(null)}>
              חזרה
            </Btn>
          </div>
        </div>
      )}
      {mode === "swap" && (
        <div className="mt-2">
          <p className="pb-1">{can.length > 0 ? "איזה זר הלקוח בחר? המחיר לא משתנה." : "אין כרגע זר אחר פנוי."}</p>
          <div className="flex flex-wrap gap-2">
            {can.map((s) => (
              <Btn key={s.id} small tone="outline" disabled={busy !== null} onClick={() => void fix("swap", s)}>
                {busy === s.id ? "שומר…" : s.title}
              </Btn>
            ))}
            <Btn small tone="outline" className="border-transparent bg-transparent" disabled={busy !== null} onClick={() => setMode(null)}>
              חזרה
            </Btn>
          </div>
        </div>
      )}
    </OpenRow>
  );
}

// ---------- 3. The split ----------

function Split({ data, reload, undo, next }: StepProps) {
  const { busy, tap } = useTap();
  const draft = useSplitDraft(data.split, { undo, onSaved: reload });
  const missing = data.missing.reduce((n, m) => n + m.short, 0);
  return (
    <>
      {!data.split.lockedAt && data.phase === "friday" && <Muted className="pb-1">{missing > 0 ? "קודם מסיימים עם ההזמנות שחסר להן זר." : "קודם מסיימים לספור."}</Muted>}
      <SplitLines draft={draft} />
      <SplitFoot draft={draft} />
      <h3 className="pb-1 pt-5 font-medium">כמה עודף לשים בכל קופה</h3>
      {data.stalls.map((s) => (
        <DayPlanLine key={s.id} stall={s} reload={reload} undo={undo} />
      ))}
      {!data.planReady && <Warn className="pt-1">העודף יישמר אחרי הרצת מיגרציה 064.</Warn>}
      {!data.split.done && data.phase !== "before" && (
        <Btn
          className="mt-3"
          disabled={busy !== null}
          onClick={async () => {
            const ok = await tap("done", async () => {
              if (!(await draft.finish())) throw new Error("החלוקה עוד לא נשמרה. נסו שוב.");
              await send({ do: "step", step: "split", done: true });
            });
            if (ok) next();
          }}
        >
          {busy ? "שומר…" : "החלוקה מוכנה"}
        </Btn>
      )}
    </>
  );
}

function DayPlanLine({ stall, reload, undo }: { stall: Desk["stalls"][number]; reload: () => void; undo: StepProps["undo"] }) {
  const cash = useAutosave<number | null>({
    value: stall.cash_float,
    save: (v) => send({ do: "plan", stall_id: stall.id, cash_float: v }),
    onSaved: reload,
    undo,
    undoText: (v) => `נשמר ✓ ${stall.name}: עודף ${ils(v)}`,
  });
  return (
    <div className="border-t border-line">
      <div className="flex min-h-[52px] items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate">{stall.name}</span>
          {stall.closes_at && <span className="block text-sm text-muted-foreground">סוגרים ב-{stall.closes_at}</span>}
        </span>
        <MoneyField
          label={`עודף בקופה של ${stall.name}`}
          field={cash}
          placeholder="—"
          className="w-[6.5rem] shrink-0 [&_input]:w-full [&_input]:placeholder:text-base [&_input]:placeholder:font-normal"
        />
      </div>
      {cash.status === "error" && <SaveNote field={cash} />}
    </div>
  );
}

// ---------- 5. The stalls now ----------

function Live({ data }: StepProps) {
  const now = useNow();
  const [open, setOpen] = React.useState<string | null>(null);
  return (
    <>
      {data.stalls.map((s) => {
        const c = data.closing.stalls.find((x) => x.stall.id === s.id);
        const lines = c?.lines ?? [];
        const waits = isClosed(s) ? ordersAt(data.orders, s.id).left : 0;
        const left = lines.reduce((n, l) => n + expectedLeft(l), 0);
        // Every stall says how many it has, from the split on: not only the ones that already have an order.
        const got = lines.reduce((n, l) => n + l.dropped + l.transfers_in, 0);
        const out = lines.filter((l) => l.dropped > 0 && expectedLeft(l) === 0);
        const late = s.is_open && (minutesToClose(data.friday, s.closes_at, now) ?? 1) <= 0;
        const state =
          isClosed(s) && s.closed_at
            ? `נסגר ב-${formatTime(s.closed_at)}`
            : late
              ? `עוד לא סגר (${s.closes_at})`
              : s.is_open
                ? `פתוח${s.closes_at ? ` עד ${s.closes_at}` : ""}`
                : s.opened_at
                  ? "סגור"
                  : s.brought
                    ? "הזרים שם, עוד לא נפתח"
                    : "עוד לא נפתח";
        return (
          <OpenRow
            key={s.id}
            title={
              <>
                <b className="font-medium">{s.name}</b>
                {s.sellers.length > 0 && <span className="text-sm text-muted-foreground"> {s.sellers.map((p) => first(p.name)).join(", ")}</span>}
              </>
            }
            sub={<span className={cn(late && "text-attention-ink")}>{state}</span>}
            end={
              <span className="text-end leading-snug">
                {waits > 0 && <span className="block font-medium text-attention-ink">{waits === 1 ? "הזמנה אחת לא יצאה" : `${waits} הזמנות לא יצאו`}</span>}
                <span className="block text-muted-foreground">{got === 0 ? "לא חולקו זרים" : s.opened_at || s.is_open ? `נשארו ${left} למכירה` : `${left} זרים למכירה`}</span>
              </span>
            }
            open={open === s.id}
            onToggle={() => setOpen(open === s.id ? null : s.id)}
          >
            <h4 className="font-medium">{s.sellers.length > 1 ? "מוכרים" : "מוכר"}</h4>
            {s.sellers.map((p, i) => (
              <div key={`${p.name}-${i}`} className="flex min-h-11 items-center justify-between gap-2">
                <span className="min-w-0 truncate">{p.name}</span>
                {p.phone && (
                  <a href={telLink(p.phone)} aria-label={`להתקשר ל${first(p.name)}`} className={ICON}>
                    <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
                  </a>
                )}
              </div>
            ))}
            {s.sellers.length === 0 && <Muted className="pb-1">אין מוכר משובץ</Muted>}
            {lines.length > 0 && (
              <table className="mt-1 w-full border-t border-line text-sm tabular-nums">
                <thead>
                  <tr className="text-muted-foreground">
                    <th scope="col" className="pb-1 pt-2 text-start text-base font-medium text-foreground">
                      זרים בדוכן
                    </th>
                    <th scope="col" className="w-14 font-normal">
                      הוזמנו
                    </th>
                    <th scope="col" className="w-14 font-normal">
                      נמכרו
                    </th>
                    <th scope="col" className="w-14 font-normal">
                      נשארו
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.product_id}>
                      <td className="py-1">{l.title}</td>
                      <td className="text-center text-muted-foreground">{l.orders}</td>
                      <td className="text-center text-muted-foreground">{l.sold}</td>
                      <td className="text-center font-medium">{expectedLeft(l)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {out.length > 0 && <Muted className="pt-1">נגמר: {out.map((l) => l.title).join(", ")}</Muted>}
          </OpenRow>
        );
      })}
      {data.stalls.length === 0 && <Muted>אין דוכנים פעילים</Muted>}
    </>
  );
}

// ---------- 6. The day's summary ----------

/** What the manager confirmed or fixed. `ok*` keeps the number that was confirmed: a newer count asks again. */
type SummaryDraft = { okLeft: number; okCash: number; left: Record<string, number>; whyLeft: string; cash: number | null; whyCash: string };
const DRAFT_KEY = (friday: string) => `staff.friday.close.${friday}`;

function readDraft(friday: string): Partial<SummaryDraft> | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(DRAFT_KEY(friday)) ?? "null");
    return v && typeof v === "object" ? (v as Partial<SummaryDraft>) : null;
  } catch {
    return null;
  }
}

const ANSWER = "inline-flex h-12 items-center justify-center rounded-xl border text-base font-medium";

/** One proposed number and two answers: "נכון" confirms it, "לתקן" opens it to fix, with "why?". */
function Proposed({
  title,
  sub,
  value,
  ok,
  changed,
  fixing,
  why,
  whyLabel,
  onOk,
  onFix,
  onWhy,
  children,
}: {
  title: string;
  sub?: React.ReactNode;
  value: string;
  ok: boolean;
  /** The number is not the proposed one any more. */
  changed: boolean;
  fixing: boolean;
  why: string;
  whyLabel: string;
  onOk: () => void;
  onFix: () => void;
  onWhy: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-line py-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0">{title}</span>
        <b className="shrink-0 text-2xl font-medium tabular-nums">{value}</b>
      </div>
      {sub}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-label={`נכון: ${title}`}
          aria-pressed={ok && !changed}
          onClick={onOk}
          className={cn(ANSWER, ok && !changed ? "border-success bg-success text-white" : "border-input bg-white")}
        >
          {ok && !changed ? "נכון ✓" : "נכון"}
        </button>
        <button
          type="button"
          aria-label={`לתקן: ${title}`}
          aria-expanded={fixing}
          onClick={onFix}
          className={cn(ANSWER, changed ? "border-primary bg-primary text-white" : fixing ? "border-primary bg-secondary" : "border-input bg-white")}
        >
          {changed && ok ? "תוקן ✓" : "לתקן"}
        </button>
      </div>
      {fixing && (
        <div className="mt-2 rounded-xl bg-secondary/60 px-3 py-2">
          {children}
          <input
            value={why}
            onChange={(e) => onWhy(e.target.value)}
            maxLength={140}
            placeholder="למה? למשל: נשברו שניים"
            aria-label={whyLabel}
            className="my-1 h-12 w-full rounded-lg border border-input bg-white px-3 text-base outline-none focus:border-primary"
          />
        </div>
      )}
    </div>
  );
}

function Summary({ data, undo, next }: StepProps) {
  const { toast } = useToast();
  const { busy, tap } = useTap();
  const day = dayStart(data.closing.stalls, data.closing.seller);
  const approved = data.closing.stalls.length > 0 && data.closing.stalls.every((s) => s.saved);
  // Only what the manager did here. It stays on this phone until the day is approved.
  const [draft, setDraft] = React.useState<Partial<SummaryDraft>>(() => (typeof window === "undefined" ? {} : (readDraft(data.friday) ?? {})));
  const [fix, setFix] = React.useState<{ left?: boolean; cash?: boolean }>({ left: draft.left !== undefined, cash: draft.cash !== undefined });
  const change = (patch: Partial<SummaryDraft>) =>
    setDraft((d) => {
      const nextDraft = { ...d, ...patch };
      try {
        window.localStorage.setItem(DRAFT_KEY(data.friday), JSON.stringify(nextDraft));
      } catch {
        /* the numbers are still on the screen */
      }
      return nextDraft;
    });

  const leftOf = (id: string, own: number) => draft.left?.[id] ?? own;
  const totalLeft = day.products.reduce((n, p) => n + leftOf(p.id, p.left), 0);
  const proposedLeft = day.products.reduce((n, p) => n + p.left, 0);
  const leftChanged = day.products.some((p) => leftOf(p.id, p.left) !== p.left);

  // The manager writes all the cash there is; the change from the morning is taken off here.
  const floats = data.stalls.reduce((n, s) => n + (data.closing.seller[s.id]?.openingCash ?? s.cash_float ?? 0), 0);
  const proposedCash = day.cash + floats;
  const cash = draft.cash !== undefined ? draft.cash : proposedCash;
  const cashChanged = cash !== proposedCash;
  const money = plainField(cash, (v) => change({ cash: v, okCash: undefined }));

  const gaps = data.closing.stalls
    .filter((s) => s.saved || takingsOf(data.closing.seller[s.stall.id]) !== null)
    .map((s) => ({ name: s.stall.name, gap: Math.round(day.own[s.stall.id].cash - s.cashExpected) }))
    .filter((g) => g.gap !== 0);
  const digital = Object.values(data.closing.digital).reduce((a, b) => a + b, 0);
  const waiting = data.stalls.filter((s) => !isClosed(s) && !data.closing.stalls.find((c) => c.stall.id === s.id)?.saved).map((s) => s.name);
  // Counted after the day was approved: the newer count is shown, and the day is approved again.
  const late = data.closing.stalls.filter((s) => countedLate(s.saved, data.closing.seller[s.stall.id])).map((s) => s.stall.name);
  const settled = approved && late.length === 0;
  const changed = Object.keys(draft).some((k) => draft[k as keyof SummaryDraft] !== undefined);

  const whyLeft = draft.whyLeft ?? "";
  const whyCash = draft.whyCash ?? "";
  // A fixed number needs its "why"; a proposed one needs the ✓.
  const leftOk = leftChanged ? whyLeft.trim() !== "" : draft.okLeft === proposedLeft || (settled && draft.okLeft === undefined);
  const cashOk = cash !== null && (cashChanged ? whyCash.trim() !== "" : draft.okCash === proposedCash || (settled && draft.okCash === undefined));

  async function approve() {
    const saved = splitNote(data.closing.stalls.find((s) => s.saved?.gap_note)?.saved?.gap_note);
    const whys = [leftChanged && `זרים: ${whyLeft.trim()}`, cashChanged && `מזומן: ${whyCash.trim()}`].filter(Boolean).join(", ");
    const ok = await tap("close", () =>
      send({
        do: "close",
        left: Object.fromEntries(day.products.map((p) => [p.id, leftOf(p.id, p.left)])),
        cash: cashChanged && cash !== null ? Math.max(0, cash - floats) : null,
        to: saved.to,
        note: whys || saved.note,
      }),
    );
    if (!ok) return;
    try {
      window.localStorage.removeItem(DRAFT_KEY(data.friday));
    } catch {
      /* ignore */
    }
    setDraft({});
    setFix({});
    toast({ title: "היום סוכם ✓", variant: "success" });
    next();
  }

  return (
    <>
      {late.length > 0 && <Warn>{late.join(", ")}: ספרו אחרי האישור. המספרים עודכנו, צריך לאשר שוב.</Warn>}
      <Proposed
        title="זרים שאמורים להישאר"
        value={String(totalLeft)}
        ok={leftOk}
        changed={leftChanged}
        fixing={fix.left === true}
        why={whyLeft}
        whyLabel="למה מספר הזרים שונה?"
        onWhy={(v) => change({ whyLeft: v })}
        onFix={() => setFix((f) => ({ ...f, left: !f.left }))}
        onOk={() => {
          // "Right": the proposed number, also after a fix.
          const was = draft;
          if (leftChanged) undo.show("חזר למספר של המערכת", async () => change(was));
          change({ left: undefined, whyLeft: undefined, okLeft: proposedLeft });
          setFix((f) => ({ ...f, left: false }));
        }}
        sub={leftChanged && <p className="text-sm text-muted-foreground">לפי המערכת {proposedLeft}</p>}
      >
        {day.products.length === 0 && <Muted>לא היו זרים בדוכנים היום</Muted>}
        {day.products.map((p) => (
          <div key={p.id} className="flex min-h-[52px] items-center justify-between gap-2">
            <span className="min-w-0 truncate">{p.title}</span>
            <Stepper
              label={`נשארו ${p.title}`}
              value={leftOf(p.id, p.left)}
              max={10_000}
              onChange={(n) => {
                const was = draft.left;
                change({ left: { ...draft.left, [p.id]: n }, okLeft: undefined });
                undo.show(`${p.title}: נשארו ${n}`, async () => change({ left: was }));
              }}
            />
          </div>
        ))}
      </Proposed>
      <Proposed
        title="מזומן שאמור להיות בסוף"
        value={cash === null ? "—" : ils(cash)}
        ok={cashOk}
        changed={cashChanged}
        fixing={fix.cash === true}
        why={whyCash}
        whyLabel="למה המזומן שונה?"
        onWhy={(v) => change({ whyCash: v })}
        onFix={() => setFix((f) => ({ ...f, cash: !f.cash }))}
        onOk={() => {
          const was = draft;
          if (cashChanged) undo.show("חזר למספר של המערכת", async () => change(was));
          change({ cash: undefined, whyCash: undefined, okCash: proposedCash });
          setFix((f) => ({ ...f, cash: false }));
        }}
        sub={
          <div className="text-sm text-muted-foreground">
            {cashChanged && <p>לפי המערכת {ils(proposedCash)}</p>}
            <p>{floats > 0 ? `כולל עודף מהבוקר ${ils(floats)}, שיורד לבד` : "לא נרשם עודף מהבוקר"}</p>
            {gaps.map((g) => (
              <p key={g.name} className={cn(g.gap < 0 && "text-attention-ink")}>
                {g.name}: {g.gap < 0 ? `חסרים ${ils(-g.gap)}` : `${ils(g.gap)} יותר מהמכירות`}
              </p>
            ))}
          </div>
        }
      >
        <div className="flex min-h-[52px] items-center justify-between gap-2">
          <span>כמה מזומן יש בכל הקופות</span>
          <MoneyField label="כמה מזומן יש בסוף" field={money} />
        </div>
      </Proposed>
      {digital > 0 && (
        <div className="flex min-h-11 items-center justify-between gap-2 border-b border-line text-sm text-muted-foreground">
          <span>ביט ופייבוקס בדוכנים</span>
          <span className="tabular-nums">{ils(digital)}</span>
        </div>
      )}
      {waiting.length > 0 && !approved && <Muted className="pt-2">עוד לא סגרו: {waiting.join(", ")}. האישור יסגור גם אותם.</Muted>}
      {!data.closing.ready && <Warn className="pt-2">כדי לשמור את הסיכום צריך להריץ את מיגרציה 055.</Warn>}
      {(!settled || changed) && data.phase !== "before" && (
        <>
          <Btn className="mt-3" disabled={busy !== null || !data.closing.ready || data.closing.stalls.length === 0 || !leftOk || !cashOk} onClick={() => void approve()}>
            {busy ? "שומר…" : approved ? "לאשר שוב" : "לאשר ולסגור את היום"}
          </Btn>
          {(!leftOk || !cashOk) && <Muted className="pt-1.5 text-center">{(leftChanged && !leftOk) || (cashChanged && !cashOk) ? "חסר למה המספר שונה" : 'לוחצים "נכון" או "לתקן" בשני המספרים'}</Muted>}
        </>
      )}
    </>
  );
}
