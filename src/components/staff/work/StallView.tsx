"use client";

// The seller at the stall (demo board "מוכר בדוכן"): open the stall with a
// count, sell from big tiles, see every sale with a cancel on each line,
// hand over website orders, and close the stall whenever the seller decides.

import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Pill, Quiet, Segmented, Stepper, TopTabs, Warn, ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime, useStaffData } from "@/lib/staff/work/client";
import { paymentStatus } from "@/lib/staff/work/courier";
import { usePreloaded } from "@/components/staff/Preload";
import { NewPickupAlert } from "./NewPickupAlert";
import { SaleSheet, type JustSold } from "./SaleSheet";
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
  const [stallId, setStallId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("sell");
  const [view, setView] = useState<View>("main");
  const [selling, setSelling] = useState<StallProduct | null>(null);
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
        accepts: (u: string) =>
          u === "/api/staff/stall" || (!!brought.data.stall && u === `/api/staff/stall?stall_id=${encodeURIComponent(brought.data.stall.id)}`),
      },
    [brought],
  );
  const { data, error, loading, reload } = useStaffData<StallData>(url, POLL_MS, pre ?? null);

  useEffect(() => {
    if (!data?.stall) return;
    if (!stallId || !data.stalls.some((s) => s.id === stallId)) setStallId(data.stall.id);
  }, [data, stallId]);

  function chooseStall(id: string) {
    setStallId(id);
    setView("main");
    try {
      window.localStorage.setItem(STALL_KEY, id);
    } catch {
      /* ignore */
    }
  }

  async function run(id: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(id);
    try {
      await fn();
      if (done) toast({ title: done, variant: "success" });
      void reload(true);
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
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
      <select
        value={stall.id}
        onChange={(e) => chooseStall(e.target.value)}
        aria-label="בחירת דוכן"
        className="h-10 rounded-[10px] border border-border bg-card px-2 text-sm"
      >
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
  const needsOpening = friday && !stall.is_open && !counts.open && !closedToday;

  if (needsOpening) {
    return (
      <>
        <Header title="פתיחת דוכן" sub={stall.name} actions={picker} />
        <OpenStall
          products={products}
          dropped={dropped}
          busy={busy === "open"}
          onOpen={(c) =>
            void run("open", () => api("/api/staff/stall/count", { method: "POST", json: { stall_id: stall.id, kind: "open", counts: c } }), "הדוכן פתוח")
          }
        />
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

  if (view === "close") {
    return (
      <>
        <Header title="סגירת דוכן" back={() => setView("main")} />
        <CloseStall
          products={products}
          dropped={dropped}
          sales={sales}
          cashBySales={data.summary?.cash ?? 0}
          busy={busy === "close"}
          onClose={(c, cash) =>
            void run(
              "close",
              async () => {
                await api("/api/staff/stall/count", { method: "POST", json: { stall_id: stall.id, kind: "close", counts: c, cash_counted: cash } });
                setView("main");
              },
              "הדוכן נסגר",
            )
          }
        />
      </>
    );
  }

  const pickups = data.pickupOrders ?? [];
  const deliveries = data.deliveryOrders ?? [];
  const waiting = pickups.filter((o) => o.status !== "completed").length + deliveries.filter((o) => !o.with_courier).length;

  return (
    <>
      <NewPickupAlert stallId={stall.id} orders={data.newOrders ?? []} active={stall.is_open && isFriday(data.today)} />
      <Header title={stall.name} actions={picker} />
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
          {!friday && <Muted>המכירה נפתחת בשישי</Muted>}
          {closedToday && (
            <Box className="flex items-center justify-between">
              <span>הדוכן סגור</span>
              <Btn
                tone="outline"
                small
                disabled={busy === "reopen"}
                onClick={() =>
                  void run("reopen", () => api("/api/staff/stall/open", { method: "POST", json: { stall_id: stall.id, is_open: true } }), "הדוכן פתוח")
                }
              >
                פתיחה מחדש
              </Btn>
            </Box>
          )}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={!friday}
                onClick={() => setSelling(p)}
                className="overflow-hidden rounded-xl border border-border bg-card text-start transition active:scale-[0.98] disabled:opacity-60"
              >
                {p.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" className="h-20 w-full object-cover" />
                ) : (
                  <div className="h-20 bg-[#E9C9C1]" />
                )}
                <div className="px-2.5 py-2 text-[15px]">
                  <div className="line-clamp-1">{p.title}</div>
                  <div className="text-lg font-medium tabular-nums">{ils(p.price_standard)}</div>
                </div>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setView("history")} className="text-start">
            <Box className="flex items-center justify-between">
              <span>היסטוריה · {sales.filter((s) => s.status === "completed").length} מכירות</span>
              <b aria-hidden="true">‹</b>
            </Box>
          </button>
          {friday && stall.is_open && (
            <Btn tone="outline" className="mt-3" onClick={() => setView("close")}>
              סגור דוכן
            </Btn>
          )}
        </div>
      ) : (
        <OrdersTab pickups={pickups} deliveries={deliveries} busy={busy} run={run} />
      )}

      <SaleSheet
        product={selling}
        stallId={stall.id}
        stallName={stall.name}
        bit={data.bit}
        onClose={() => setSelling(null)}
        onSold={(sold) => {
          setJustSold(sold);
          void reload(true);
        }}
      />
      {justSold && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-md items-center gap-3 rounded-xl bg-[#1E2934] px-4 py-2.5 text-[15px] text-white shadow-lg"
        >
          <span className="min-w-0 flex-1 truncate">נרשם: {justSold.text}</span>
          <button
            type="button"
            className="min-h-11 shrink-0 rounded-lg border border-white/70 px-3 text-sm"
            disabled={busy === justSold.orderId}
            onClick={() => {
              const s = justSold;
              setJustSold(null);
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

/** First thing on Friday: count what arrived, then "פותחים". */
function OpenStall({
  products,
  dropped,
  busy,
  onOpen,
}: {
  products: StallProduct[];
  dropped: Record<string, number> | null;
  busy: boolean;
  onOpen: (counts: Record<string, number>) => void;
}) {
  const list = useMemo(() => {
    const withDrop = products.filter((p) => (dropped?.[p.id] ?? 0) > 0);
    return withDrop.length ? withDrop : products;
  }, [products, dropped]);
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(list.map((p) => [p.id, dropped?.[p.id] ?? p.stock ?? 0])),
  );
  const diffs = list.filter((p) => dropped && (dropped[p.id] ?? 0) !== (counts[p.id] ?? 0));
  return (
    <div className="flex min-h-[60vh] flex-col gap-2.5">
      <Box className="py-1">
        {list.map((p) => (
          <Line key={p.id}>
            <span className="min-w-0 truncate">{p.title}</span>
            <Stepper
              label={p.title}
              value={counts[p.id] ?? 0}
              warn={!!dropped && (dropped[p.id] ?? 0) !== (counts[p.id] ?? 0)}
              onChange={(n) => setCounts((c) => ({ ...c, [p.id]: n }))}
            />
          </Line>
        ))}
      </Box>
      {diffs.map((p) => (
        <Warn key={p.id}>
          הנהג רשם {dropped?.[p.id] ?? 0} {p.title}
        </Warn>
      ))}
      <div className="flex-1" />
      <Btn disabled={busy} onClick={() => onOpen(counts)}>
        {busy ? "פותח…" : "פותחים"}
      </Btn>
    </div>
  );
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
          <Line key={s.id} className={cn(cancelled && "text-[#8a8f96]")}>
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
                className={cn(
                  "min-h-11 shrink-0 rounded-lg border px-3 text-sm",
                  arm === s.id ? "border-[#7A3A2A] bg-[#7A3A2A] text-white" : "border-[#1E2934] bg-white text-[#1E2934]",
                )}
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

function PayPill({ o }: { o: PickupOrder }) {
  const pay = paymentStatus(o);
  if (pay.kind === "collect") return <Pill tone="warn">מזומן · {ils(pay.amount)} במקום</Pill>;
  if (pay.kind === "paid") return <Pill tone="ok">{PAY_LABEL[pay.method] ?? pay.method} · שולם</Pill>;
  return <Pill>{ils(o.total_amount)}</Pill>;
}

function OrderCard({
  o,
  done,
  donePill,
  action,
  onDo,
  onUndo,
  busy,
}: {
  o: PickupOrder;
  done: boolean;
  donePill: React.ReactNode;
  action: string;
  onDo: () => void;
  onUndo?: () => void;
  busy: boolean;
}) {
  return (
    <Box className={cn(done && "bg-[#F7F6F2]")}>
      <div className="flex items-start justify-between gap-2">
        <b className="font-medium">{o.customer_name}</b>
        {done ? donePill : <PayPill o={o} />}
      </div>
      <Muted className="mt-1">{(o.items ?? []).map((it) => `${it.qty} × ${it.title}`).join(", ")}</Muted>
      {!done && o.greeting_note && <Muted>כרטיס: &quot;{o.greeting_note}&quot;</Muted>}
      {!done && o.notes && <Muted>הערה: {o.notes}</Muted>}
      {done ? (
        onUndo && (
          <Btn tone="outline" className="mt-2.5" disabled={busy} onClick={onUndo}>
            ביטול
          </Btn>
        )
      ) : (
        <Btn className="mt-2.5" disabled={busy} onClick={onDo}>
          {action}
        </Btn>
      )}
    </Box>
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
  run: (id: string, fn: () => Promise<unknown>, done?: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<"delivery" | "pickup">(deliveries.length || !pickups.length ? "delivery" : "pickup");
  const list = kind === "pickup" ? pickups : deliveries;
  return (
    <div className="flex flex-col gap-2.5">
      <Segmented
        label="סוג הזמנה"
        value={kind}
        onChange={setKind}
        options={[
          { key: "delivery", label: `משלוח · ${deliveries.length}` },
          { key: "pickup", label: `איסוף · ${pickups.length}` },
        ]}
      />
      {list.length === 0 && <Quiet>אין הזמנות</Quiet>}
      {kind === "pickup"
        ? pickups.map((o) => {
            const done = o.status === "completed";
            const pay = paymentStatus(o);
            return (
              <OrderCard
                key={o.id}
                o={o}
                done={done}
                busy={busy === o.id}
                donePill={<Pill tone="ok">נאסף ✓{pay.kind === "collect" ? ` · מזומן ${ils(pay.amount)}` : ""}</Pill>}
                action="נאסף"
                onDo={() => void run(o.id, () => api(`/api/staff/stall/pickup/${o.id}`, { method: "POST" }))}
                onUndo={() => void run(o.id, () => api(`/api/staff/stall/pickup/${o.id}`, { method: "DELETE" }))}
              />
            );
          })
        : deliveries.map((o) => (
            <OrderCard
              key={o.id}
              o={o}
              done={o.with_courier}
              busy={busy === o.id}
              donePill={<Pill>{o.delivered ? "נמסר ✓" : "אצל השליח ✓"}</Pill>}
              action="נמסר לשליח"
              onDo={() => void run(o.id, () => api(`/api/staff/stall/handoff/${o.id}`, { method: "POST" }))}
              onUndo={o.delivered ? undefined : () => void run(o.id, () => api(`/api/staff/stall/handoff/${o.id}`, { method: "DELETE" }))}
            />
          ))}
    </div>
  );
}

/** End of the day: what is left of each bouquet and the cash in the till, against the sales. */
function CloseStall({
  products,
  dropped,
  sales,
  cashBySales,
  busy,
  onClose,
}: {
  products: StallProduct[];
  dropped: Record<string, number> | null;
  sales: StallSale[];
  cashBySales: number;
  busy: boolean;
  onClose: (counts: Record<string, number>, cash: number | null) => void;
}) {
  const list = useMemo(() => {
    const sold = new Set(sales.flatMap((s) => (s.items ?? []).map((it) => it.productId)));
    return products.filter((p) => (dropped?.[p.id] ?? 0) > 0 || p.initial_stock > 0 || p.stock > 0 || sold.has(p.id));
  }, [products, dropped, sales]);
  const [left, setLeft] = useState<Record<string, number>>(() => Object.fromEntries(list.map((p) => [p.id, Math.max(0, p.stock)])));
  const [cash, setCash] = useState("");
  const cashNum = cash.trim() === "" ? null : Number(cash);
  return (
    <div className="flex min-h-[60vh] flex-col gap-2.5">
      <Muted>נשארו</Muted>
      <Box className="py-1">
        {list.length === 0 && <Muted className="py-2">אין זרים בדוכן</Muted>}
        {list.map((p) => (
          <Line key={p.id}>
            <span className="min-w-0 truncate">{p.title}</span>
            <Stepper label={p.title} value={left[p.id] ?? 0} onChange={(n) => setLeft((c) => ({ ...c, [p.id]: n }))} />
          </Line>
        ))}
      </Box>
      <Muted>מזומן בקופה</Muted>
      <Box className="flex items-center gap-1 text-xl font-medium">
        <span>₪</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          value={cash}
          onChange={(e) => setCash(e.target.value)}
          aria-label="מזומן בקופה"
          className="w-full bg-transparent tabular-nums outline-none"
          placeholder="0"
        />
      </Box>
      <Muted>לפי המכירות: {ils(cashBySales)}</Muted>
      {cashNum !== null && Math.abs(cashNum - cashBySales) >= 1 && (
        <Warn>
          {cashNum < cashBySales ? "חסרים" : "יש עודף של"} {ils(Math.abs(cashNum - cashBySales))}
        </Warn>
      )}
      <div className="flex-1" />
      <Btn disabled={busy || (cashNum !== null && !(cashNum >= 0))} onClick={() => onClose(left, cashNum)}>
        {busy ? "סוגר…" : "סגור דוכן"}
      </Btn>
    </div>
  );
}

