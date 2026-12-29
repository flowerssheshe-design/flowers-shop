"use client";

// The seller at the stall: "פתחתי דוכן" (the change in the till and the time),
// the website orders to put aside, big tiles to sell (several bouquets in one
// sale, Bit number and QR), every sale with a cancel, and "סגרתי דוכן" with what
// is left and the cash. The pieces around the selling are in StallDay.tsx.

import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Quiet, Segmented, TopTabs, ils } from "@/components/staff/ui/kit";
import { CheckMark, OpenRow, OrderNotes, notesLine } from "@/components/staff/ui/OpenRow";
import { phoneMatches } from "@/lib/customer-phone";
import { Some } from "@/components/staff/ui/Some";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime, useStaffData } from "@/lib/staff/work/client";
import { paymentStatus } from "@/lib/staff/work/courier";
import { countdownText, minutesToClose } from "@/lib/staff/work/friday";
import { useNow } from "@/lib/staff/work/use-now";
import { usePreloaded } from "@/components/staff/Preload";
import { NewPickupAlert } from "./NewPickupAlert";
import { PREVIEW_SALE, SaleSheet, cartCount, cartTotal, type CartLine, type JustSold } from "./SaleSheet";
import { BitPayModal } from "./BitPayModal";
import { ClosedStall, CloseStall, ClosingSoon, OpenStall, SetAside } from "./StallDay";
import { StallPushToggle } from "./StallPushToggle";
import type { DeliveryAtStall, PickupOrder, StallData, StallProduct, StallSale } from "./stall-types";

const POLL_MS = 10_000;
const UNDO_BAR_MS = 8_000;
const STALL_KEY = "staff.stall.selected";

type Tab = "sell" | "orders";
type View = "main" | "history" | "close";

function isFriday(date: string | undefined): boolean {
  return !!date && new Date(`${date}T12:00:00Z`).getUTCDay() === 5;
}

const PAY_LABEL: Record<string, string> = { cash: "מזומן", bit: "ביט", paybox: "פייבוקס" };

export function StallView({ meId: _meId }: { meId: string }) {
  const { toast } = useToast();
  const now = useNow();
  const [stallId, setStallId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("sell");
  const [view, setView] = useState<View>("main");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [paying, setPaying] = useState(false);
  const [bitOpen, setBitOpen] = useState(false);
  /** Not Friday: the owner (or a seller) can still look at the sale screen. */
  const [preview, setPreview] = useState(false);
  const [justSold, setJustSold] = useState<JustSold | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    try {
      setStallId(window.localStorage.getItem(STALL_KEY));
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!justSold) return;
    const t = window.setTimeout(() => setJustSold(null), UNDO_BAR_MS);
    return () => window.clearTimeout(t);
  }, [justSold]);

  const url = ready ? `/api/staff/stall${stallId ? `?stall_id=${encodeURIComponent(stallId)}` : ""}` : null;
  // The page brings the default stall; it fits unless this phone chose another one.
  const brought = usePreloaded<StallData>("/api/staff/stall");
  const pre = useMemo(
    () =>
      brought && {
        ...brought,
        accepts: (u: string) => u === "/api/staff/stall" || (!!brought.data.stall && u === `/api/staff/stall?stall_id=${encodeURIComponent(brought.data.stall.id)}`),
      },
    [brought],
  );
  const { data, error, loading, reload } = useStaffData<StallData>(url, POLL_MS, pre ?? null);

  useEffect(() => {
    if (!data?.stall) return;
    if (!stallId || !data.stalls.some((s) => s.id === stallId)) setStallId(data.stall.id);
  }, [data, stallId]);

  /** A tap on a tile picks the bouquet (one tap in, another tap out); how many is set in the sale window. */
  function toggleInCart(p: StallProduct) {
    setCart((c) => (c.some((l) => l.product.id === p.id) ? c.filter((l) => l.product.id !== p.id) : [...c, { product: p, qty: 1, price: String(p.price_standard) }]));
  }

  function chooseStall(id: string) {
    setCart([]);
    setStallId(id);
    setView("main");
    try {
      window.localStorage.setItem(STALL_KEY, id);
    } catch {
      /* ignore */
    }
  }

  async function run(id: string, fn: () => Promise<unknown>, done?: string): Promise<boolean> {
    setBusy(id);
    try {
      await fn();
      if (done) toast({ title: done, variant: "success" });
      void reload(true);
      return true;
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const products = useMemo(() => data?.products ?? [], [data?.products]);

  if (!ready || (loading && !data)) return <Header title="הדוכן" />;
  if (error && !data) {
    return (
      <>
        <Header title="הדוכן" />
        <Quiet>
          {error}
          <Btn tone="outline" small className="mx-auto mt-3" onClick={() => void reload()}>
            לנסות שוב
          </Btn>
        </Quiet>
      </>
    );
  }
  if (!data) return null;
  if (!data.stall) {
    return (
      <>
        <Header title="הדוכן" />
        <Quiet>{data.canChooseStall ? "אין דוכנים פעילים" : "לא שובצת לדוכן השבוע"}</Quiet>
      </>
    );
  }

  const stall = data.stall;
  const picker =
    data.stalls.length > 1 ? (
      <select value={stall.id} onChange={(e) => chooseStall(e.target.value)} aria-label="בחירת דוכן" className="h-10 rounded-[10px] border border-border bg-card px-2 text-sm">
        {data.stalls.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    ) : undefined;

  const sales = data.sales ?? [];
  const counts = data.counts ?? { open: null, close: null };
  const dropped = data.dropped ?? null;
  const friday = data.canSell !== false;
  const closedToday = !!counts.close && !stall.is_open;
  const minutes = stall.is_open ? minutesToClose(data.today, data.closes_at, now) : null;
  const needsOpening = !stall.is_open && !counts.open && !closedToday && !(preview && !friday);

  if (needsOpening) {
    return (
      <>
        <Header title="פתיחת דוכן" sub={stall.name} actions={picker} />
        <OpenStall
          key={stall.id}
          data={data}
          friday={friday}
          busy={busy === "open"}
          onPreview={() => setPreview(true)}
          onOpen={(cash, at) => void run("open", () => api("/api/staff/stall/count", { method: "POST", json: { stall_id: stall.id, kind: "open", cash_counted: cash, at } }), "הדוכן פתוח")}
        />
        {friday && (
          <div className="mt-3">
            <StallPushToggle manager />
          </div>
        )}
      </>
    );
  }

  if (view === "history") {
    const total = sales.filter((s) => s.status === "completed").reduce((a, s) => a + (Number(s.total_amount) || 0), 0);
    return (
      <>
        <Header title="היסטוריה" back={() => setView("main")} sub={ils(total)} />
        <History sales={sales} busy={busy} onCancel={(s) => void run(s.id, () => api(`/api/staff/stall/sales/${s.id}/cancel`, { method: "POST" }), "המכירה בוטלה")} />
      </>
    );
  }

  const pickups = data.pickupOrders ?? [];
  const deliveries = data.deliveryOrders ?? [];
  const waitingPickups = pickups.filter((o) => o.status !== "completed");
  const waitingDeliveries = deliveries.filter((o) => !o.with_courier);
  const waiting = waitingPickups.length + waitingDeliveries.length;

  if (view === "close") {
    return (
      <>
        <Header title="סגירת דוכן" sub={stall.name} back={() => setView("main")} />
        <CloseStall
          stallId={stall.id}
          today={data.today}
          products={products}
          dropped={dropped}
          sales={sales}
          saved={closedToday ? counts.close : null}
          waitingOrders={waiting}
          friday={friday}
          busy={busy === "close"}
          onClose={async (c, cash, at) => {
            const ok = await run("close", () => api("/api/staff/stall/count", { method: "POST", json: { stall_id: stall.id, kind: "close", counts: c, cash_counted: cash, at } }), "הדוכן נסגר");
            if (ok) setView("main");
            return ok;
          }}
        />
      </>
    );
  }

  const openedAt = counts.open?.created_at ?? null;
  const inCart = cartCount(cart);
  const bitButton = (
    <Btn tone="outline" small onClick={() => setBitOpen(true)} className="border-[#00a3a9] text-[#00757a]">
      ביט
    </Btn>
  );

  return (
    <>
      <NewPickupAlert stallId={stall.id} orders={data.newOrders ?? []} active={stall.is_open && isFriday(data.today)} />
      <Header
        title={stall.name}
        sub={openedAt && stall.is_open ? [`פתוח מ-${formatTime(openedAt)}`, countdownText(minutes)].filter(Boolean).join(" · ") : undefined}
        actions={
          <span className="flex items-center gap-2">
            {bitButton}
            {picker}
          </span>
        }
      />
      <TopTabs
        value={tab}
        onChange={setTab}
        options={[
          { key: "sell", label: "מכירה" },
          { key: "orders", label: waiting ? `הזמנות · ${waiting}` : "הזמנות" },
        ]}
      />

      {tab === "sell" ? (
        <div className="flex flex-col gap-2.5">
          {!friday && <Muted>תצוגה בלבד: המכירה נפתחת בשישי</Muted>}
          {stall.is_open && <ClosingSoon minutes={minutes} onClose={() => setView("close")} />}
          {closedToday ? (
            <ClosedStall
              count={counts.close}
              busy={busy === "reopen"}
              onFix={() => setView("close")}
              onReopen={() => void run("reopen", () => api("/api/staff/stall/open", { method: "POST", json: { stall_id: stall.id, is_open: true } }), "הדוכן פתוח")}
            />
          ) : (
            <SetAside
              key={stall.id}
              stallId={stall.id}
              today={data.today}
              orders={[...waitingPickups.map((o) => ({ ...o, delivery: false })), ...waitingDeliveries.map((o) => ({ ...o, delivery: true }))]}
            />
          )}
          {!closedToday && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {products.map((p) => {
                const picked = cart.some((l) => l.product.id === p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!friday && !preview}
                    onClick={() => toggleInCart(p)}
                    aria-pressed={picked}
                    aria-label={picked ? `${p.title}: בסל, לחיצה מוציאה` : `${p.title}: להוסיף לסל`}
                    className={cn(
                      "relative w-full overflow-hidden rounded-xl border bg-card text-start transition active:scale-[0.98] disabled:opacity-60",
                      picked ? "border-2 border-primary" : "border-border",
                    )}
                  >
                    {picked && (
                      <span className="absolute end-1.5 top-1.5 grid h-8 w-8 place-items-center rounded-full bg-primary text-base text-white" aria-hidden="true">
                        ✓
                      </span>
                    )}
                    {p.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" className="h-20 w-full object-cover" />
                    ) : (
                      <div className="h-20 bg-secondary" />
                    )}
                    <div className="px-2.5 py-2 text-[15px]">
                      <div className="line-clamp-1">{p.title}</div>
                      <div className="text-lg font-medium tabular-nums">{ils(p.price_standard)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <button type="button" onClick={() => setView("history")} className="text-start">
            <Box className="flex items-center justify-between">
              <span>היסטוריה · {sales.filter((s) => s.status === "completed").length} מכירות</span>
              <b aria-hidden="true">‹</b>
            </Box>
          </button>
          {((friday && stall.is_open) || (!friday && preview)) && (
            <Btn tone="outline" className="mt-3" onClick={() => setView("close")}>
              סגרתי דוכן
            </Btn>
          )}
          {friday && <StallPushToggle manager />}
          {inCart > 0 && <div className="h-16" aria-hidden="true" />}
        </div>
      ) : (
        <OrdersTab pickups={pickups} deliveries={deliveries} busy={busy} run={run} />
      )}

      {inCart > 0 && !paying && (
        <div className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-md items-center gap-2">
          <button type="button" onClick={() => setPaying(true)} className="flex min-h-14 flex-1 items-center justify-between rounded-xl bg-primary px-4 text-white shadow-lg">
            <span>{inCart === 1 ? "זר אחד" : `${inCart} זרים`} · לתשלום</span>
            <b className="text-lg font-medium tabular-nums">{ils(cartTotal(cart))}</b>
          </button>
          <button type="button" onClick={() => setCart([])} className="min-h-14 rounded-xl border border-border bg-card px-3 text-sm">
            ניקוי
          </button>
        </div>
      )}
      <SaleSheet
        open={paying && cart.length > 0}
        lines={cart}
        setLines={setCart}
        stallId={stall.id}
        stallName={stall.name}
        bit={data.bit}
        canPay={friday}
        onClose={() => setPaying(false)}
        onSold={(sold) => {
          setPaying(false);
          setCart([]);
          setJustSold(sold);
          void reload(true);
        }}
      />
      <BitPayModal open={bitOpen} onClose={() => setBitOpen(false)} amount={0} bitNumber={data.bit.number} qrUrl={data.bit.qr_url} groupUrl={data.bit.group_url} stallName={stall.name} />
      {justSold && inCart === 0 && (
        <div role="status" className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-md items-center gap-3 rounded-xl bg-primary px-4 py-2.5 text-[15px] text-white shadow-lg">
          <span className="min-w-0 flex-1 truncate">נרשם: {justSold.text}</span>
          <button
            type="button"
            className="min-h-11 shrink-0 rounded-lg border border-white/70 px-3 text-sm"
            disabled={busy === justSold.orderId}
            onClick={() => {
              const s = justSold;
              setJustSold(null);
              if (s.orderId === PREVIEW_SALE) return;
              void run(s.orderId, () => api(`/api/staff/stall/sales/${s.orderId}/cancel`, { method: "POST" }), "המכירה בוטלה");
            }}
          >
            ביטול
          </button>
        </div>
      )}
    </>
  );
}

function Header({ title, sub, back, actions }: { title: string; sub?: React.ReactNode; back?: () => void; actions?: React.ReactNode }) {
  return <StaffPageHeader title={title} sub={sub} onBack={back} refresh={false} actions={actions} />;
}

/** Every sale today, with a cancel on each line (a second tap confirms). */
function History({ sales, busy, onCancel }: { sales: StallSale[]; busy: string | null; onCancel: (s: StallSale) => void }) {
  const [arm, setArm] = useState<string | null>(null);
  useEffect(() => {
    if (!arm) return;
    const t = window.setTimeout(() => setArm(null), 3000);
    return () => window.clearTimeout(t);
  }, [arm]);
  if (sales.length === 0) return <Quiet>עוד אין מכירות היום</Quiet>;
  return (
    <Box className="py-1">
      {sales.map((s) => {
        const cancelled = s.status !== "completed";
        const items = (s.items ?? []).map((it) => `${it.qty} × ${it.title}`).join(", ");
        return (
          <Line key={s.id} className={cn(cancelled && "text-muted-foreground")}>
            <div className={cn("min-w-0", cancelled && "line-through")}>
              <div className="truncate">{items}</div>
              <Muted>
                {formatTime(s.created_at)} · {PAY_LABEL[s.payment_method ?? ""] ?? "—"} · {ils(s.total_amount)}
              </Muted>
            </div>
            {cancelled ? (
              <Muted>בוטל</Muted>
            ) : (
              <button
                type="button"
                disabled={busy === s.id}
                onClick={() => (arm === s.id ? (setArm(null), onCancel(s)) : setArm(s.id))}
                className={cn("min-h-11 shrink-0 rounded-lg border px-3 text-sm", arm === s.id ? "border-attention bg-attention-ink text-white" : "border-primary bg-white text-foreground")}
              >
                {arm === s.id ? "לבטל?" : "ביטול"}
              </button>
            )}
          </Line>
        );
      })}
    </Box>
  );
}

/** What there is to collect, or that it is paid. */
function payText(o: PickupOrder): { text: string; collect: boolean } {
  const pay = paymentStatus(o);
  if (pay.kind === "collect") return { text: `לגבות ${ils(pay.amount)} במזומן`, collect: true };
  if (pay.kind === "paid") return { text: `שולם ב${PAY_LABEL[pay.method] ?? pay.method}`, collect: false };
  return { text: ils(o.total_amount), collect: false };
}

/** One line per order: who, what, the money, and a ✓ when it left. Tap for the card and the notes. */
function OrderLine({
  o,
  done,
  doneText,
  action,
  word,
  onDo,
  onUndo,
  busy,
}: {
  o: PickupOrder;
  done: boolean;
  doneText: string;
  action: string;
  /** On the button. */
  word: string;
  onDo: () => void;
  onUndo?: () => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pay = payText(o);
  const note = notesLine(o);
  return (
    <OpenRow
      title={<span className={cn(done && "text-muted-foreground")}>{o.customer_name}</span>}
      sub={
        <>
          <span className="block truncate">{(o.items ?? []).map((it) => `${it.qty} × ${it.title}`).join(", ")}</span>
          <span className={cn("block truncate", !done && pay.collect && "font-medium text-attention-ink", done && "text-success")}>{done ? doneText : pay.text}</span>
          {!done && note && !open && <span className="block truncate">{note}</span>}
        </>
      }
      open={open}
      onToggle={note ? () => setOpen(!open) : undefined}
      actions={
        <CheckMark
          word={word}
          on={done}
          disabled={busy || (done && !onUndo)}
          label={done ? `${o.customer_name}: ${doneText}${onUndo ? ". לבטל" : ""}` : `${action}: ${o.customer_name}`}
          onClick={() => (done ? onUndo?.() : onDo())}
        />
      }
    >
      <OrderNotes notes={o.notes} greeting_note={o.greeting_note} />
    </OpenRow>
  );
}

function OrdersTab({
  pickups,
  deliveries,
  busy,
  run,
}: {
  pickups: PickupOrder[];
  deliveries: DeliveryAtStall[];
  busy: string | null;
  run: (id: string, fn: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<"delivery" | "pickup">(deliveries.some((o) => !o.with_courier) || !pickups.length ? "delivery" : "pickup");
  const [q, setQ] = useState("");
  const [showDone, setShowDone] = useState(false);
  const list = kind === "pickup" ? pickups : deliveries;
  const word = q.trim();
  const hits = <T extends PickupOrder>(all: T[]) => (word && list.length > 8 ? all.filter((o) => o.customer_name.includes(word) || phoneMatches(o.customer_phone, word)) : all);
  const left = (o: PickupOrder | DeliveryAtStall) => ("with_courier" in o ? o.with_courier : o.status === "completed");
  const pickupRow = (o: PickupOrder) => {
    const pay = paymentStatus(o);
    return (
      <OrderLine
        key={o.id}
        o={o}
        done={o.status === "completed"}
        busy={busy === o.id}
        doneText={`נאסף${pay.kind === "collect" ? `, ${ils(pay.amount)} במזומן` : ""}`}
        action="נאסף"
        word="נאסף"
        onDo={() => void run(o.id, () => api(`/api/staff/stall/pickup/${o.id}`, { method: "POST" }))}
        onUndo={() => void run(o.id, () => api(`/api/staff/stall/pickup/${o.id}`, { method: "DELETE" }))}
      />
    );
  };
  const deliveryRow = (o: DeliveryAtStall) => (
    <OrderLine
      key={o.id}
      o={o}
      done={o.with_courier}
      busy={busy === o.id}
      doneText={o.delivered ? "נמסר ללקוח" : "אצל השליח"}
      action="נמסר לשליח"
      word="השליח לקח"
      onDo={() => void run(o.id, () => api(`/api/staff/stall/handoff/${o.id}`, { method: "POST" }))}
      onUndo={o.delivered ? undefined : () => void run(o.id, () => api(`/api/staff/stall/handoff/${o.id}`, { method: "DELETE" }))}
    />
  );
  // What still waits comes first; many that left are folded.
  const rows = <T extends PickupOrder | DeliveryAtStall>(all: T[], row: (o: T) => React.ReactNode) => {
    const gone = all.filter(left);
    const fold = !word && gone.length > 3;
    return (
      <>
        <Some key={`${kind}${word}`} list={all.filter((o) => !left(o))} row={row} />
        {!fold && gone.map(row)}
        {fold && (
          <OpenRow title={<span className="text-success">{kind === "pickup" ? "נאספו ✓" : "יצאו עם השליח ✓"}</span>} end={gone.length} open={showDone} onToggle={() => setShowDone(!showDone)}>
            {gone.map(row)}
          </OpenRow>
        )}
      </>
    );
  };
  return (
    <div className="flex flex-col gap-2.5">
      <Segmented
        label="סוג הזמנה"
        value={kind}
        onChange={setKind}
        options={[
          { key: "delivery", label: `משלוח · ${deliveries.filter((o) => !left(o)).length}` },
          { key: "pickup", label: `איסוף · ${pickups.filter((o) => !left(o)).length}` },
        ]}
      />
      {list.length === 0 ? (
        <Quiet>אין הזמנות</Quiet>
      ) : (
        <>
          {list.length > 8 && (
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="חיפוש לפי שם או טלפון"
              aria-label="חיפוש הזמנה"
              className="h-11 w-full rounded-[10px] border border-input bg-white px-3 text-base outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          )}
          <Box className="py-0 pe-1.5">
            {hits<PickupOrder | DeliveryAtStall>(list).length === 0 && <Quiet>לא נמצאה הזמנה</Quiet>}
            {kind === "pickup" ? rows(hits(pickups), pickupRow) : rows(hits(deliveries), deliveryRow)}
          </Box>
        </>
      )}
      <Muted className="px-1">{kind === "pickup" ? "מסמנים כשהלקוח לקח." : "מסמנים כשהשליח לקח."}</Muted>
    </div>
  );
}
