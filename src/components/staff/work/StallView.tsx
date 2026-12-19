"use client";

// The seller at the stall (plan 5.4): "פתחתי דוכן" with what the driver
// dropped (fixable), the change in the till and the time; then website orders
// on top and big tiles to sell (several bouquets in one sale, Bit number and
// QR); every sale with a cancel; "סגרתי דוכן" with what is left and the cash.

import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader, useFolderCall } from "@/components/staff/StaffShell";
import { Phone } from "lucide-react";
import { telHref } from "@/lib/staff/shell";
import { Box, Btn, Line, Muted, Pill, Quiet, Segmented, Stepper, TopTabs, Warn, ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime, useStaffData } from "@/lib/staff/work/client";
import { paymentStatus } from "@/lib/staff/work/courier";
import { usePreloaded } from "@/components/staff/Preload";
import { NewPickupAlert } from "./NewPickupAlert";
import { PREVIEW_SALE, SaleSheet, cartCount, cartTotal, type CartLine, type JustSold } from "./SaleSheet";
import { BitPayModal } from "./BitPayModal";
import type { DeliveryAtStall, PickupOrder, StallData, StallProduct, StallSale } from "./stall-types";

const POLL_MS = 10_000;
const UNDO_BAR_MS = 8_000;
const STALL_KEY = "staff.stall.selected";

type Tab = "sell" | "orders";
type View = "main" | "history" | "close" | "transfer";

function isFriday(date: string | undefined): boolean {
  return !!date && new Date(`${date}T12:00:00Z`).getUTCDay() === 5;
}

const PAY_LABEL: Record<string, string> = { cash: "מזומן", bit: "ביט", paybox: "פייבוקס" };

/** "HH:MM" now, Israel time. */
function nowHHMM(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}

/** "נפתח ב-" / "נסגר ב-": now by default, the seller can type another time. */
function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Box className="flex items-center justify-between">
      <label htmlFor={`t-${label}`}>{label}</label>
      <input
        id={`t-${label}`}
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-border bg-transparent px-2 py-1 text-lg tabular-nums"
      />
    </Box>
  );
}

function CashField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <>
      <Muted>{label}</Muted>
      <Box className="flex items-center gap-1 text-xl font-medium">
        <span>₪</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className="w-full bg-transparent tabular-nums outline-none"
          placeholder="0"
        />
      </Box>
    </>
  );
}

function cashOf(v: string): number | null {
  return v.trim() === "" ? null : Number(v);
}

export function StallView({ meId: _meId }: { meId: string }) {
  const { toast } = useToast();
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

  /** A tap on a tile picks the bouquet (one tap in, another tap out); how many is set in the sale window. */
  function toggleInCart(p: StallProduct) {
    setCart((c) =>
      c.some((l) => l.product.id === p.id) ? c.filter((l) => l.product.id !== p.id) : [...c, { product: p, qty: 1, price: String(p.price_standard) }],
    );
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
  const needsOpening = !stall.is_open && !counts.open && !closedToday && !(preview && !friday);

  if (needsOpening) {
    return (
      <>
        <Header title="פתיחת דוכן" sub={stall.name} actions={picker} />
        <OpenStall
          products={products}
          dropped={dropped ?? data.planned ?? null}
          fromDriver={!!dropped}
          busy={busy === "open"}
          friday={friday}
          onPreview={() => setPreview(true)}
          onOpen={(c, cash, at) =>
            void run(
              "open",
              () => api("/api/staff/stall/count", { method: "POST", json: { stall_id: stall.id, kind: "open", counts: c, cash_counted: cash, at } }),
              "הדוכן פתוח",
            )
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

  if (view === "transfer") {
    return (
      <>
        <Header title="העברה לדוכן אחר" back={() => setView("main")} />
        <TransferOut
          products={products}
          stalls={data.otherStalls ?? []}
          given={data.given ?? []}
          friday={friday}
          busy={busy === "transfer"}
          onSave={(to, moves) =>
            void run(
              "transfer",
              async () => {
                for (const [product_id, qty] of Object.entries(moves)) {
                  if (qty > 0) {
                    await api("/api/staff/stall/transfer", {
                      method: "POST",
                      json: { from_stall_id: stall.id, to_stall_id: to, product_id, qty },
                    });
                  }
                }
                setView("main");
              },
              "ההעברה נרשמה",
            )
          }
        />
      </>
    );
  }

  if (view === "close") {
    return (
      <>
        <Header title="סגירת דוכן" back={() => setView("main")} />
        <FolderCall />
        <CloseStall
          products={products}
          dropped={dropped}
          sales={sales}
          friday={friday}
          busy={busy === "close"}
          onClose={(c, cash, at) =>
            void run(
              "close",
              async () => {
                await api("/api/staff/stall/count", { method: "POST", json: { stall_id: stall.id, kind: "close", counts: c, cash_counted: cash, at } });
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
  const waitingPickups = pickups.filter((o) => o.status !== "completed");
  const waitingDeliveries = deliveries.filter((o) => !o.with_courier);
  const waiting = waitingPickups.length + waitingDeliveries.length;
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
        sub={openedAt && stall.is_open ? `פתוח מ-${formatTime(openedAt)}` : undefined}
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
          {waiting > 0 && (
            <button type="button" onClick={() => setTab("orders")} className="text-start">
              <Box className="border-[#1E2934]">
                <div className="flex items-center justify-between">
                  <b className="font-medium">הזמנות להכנה · {waiting}</b>
                  <span aria-hidden="true">‹</span>
                </div>
                <Muted className="mt-1 line-clamp-2">
                  {[
                    ...waitingDeliveries.map((o) => `משלוח: ${o.customer_name}`),
                    ...waitingPickups.map((o) => `איסוף: ${o.customer_name}`),
                  ].join(" · ")}
                </Muted>
              </Box>
            </button>
          )}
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
                  picked ? "border-2 border-[#1E2934]" : "border-border",
                )}
              >
                {picked && (
                  <span className="absolute end-1.5 top-1.5 grid h-8 w-8 place-items-center rounded-full bg-[#1E2934] text-base text-white" aria-hidden="true">
                    ✓
                  </span>
                )}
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
              );
            })}
          </div>
          <button type="button" onClick={() => setView("history")} className="text-start">
            <Box className="flex items-center justify-between">
              <span>היסטוריה · {sales.filter((s) => s.status === "completed").length} מכירות</span>
              <b aria-hidden="true">‹</b>
            </Box>
          </button>
          {(data.otherStalls?.length ?? 0) > 0 && (
            <button type="button" onClick={() => setView("transfer")} className="text-start">
              <Box className="flex items-center justify-between">
                <span>העברתי לדוכן אחר{(data.given?.length ?? 0) > 0 ? ` · ${data.given?.reduce((a, g) => a + g.qty, 0)}` : ""}</span>
                <b aria-hidden="true">‹</b>
              </Box>
            </button>
          )}
          {((friday && stall.is_open) || (!friday && preview)) && (
            <Btn tone="outline" className="mt-3" onClick={() => setView("close")}>
              סגרתי דוכן
            </Btn>
          )}
          {inCart > 0 && <div className="h-16" aria-hidden="true" />}
        </div>
      ) : (
        <OrdersTab pickups={pickups} deliveries={deliveries} busy={busy} run={run} />
      )}

      {inCart > 0 && !paying && (
        <div className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-md items-center gap-2">
          <button
            type="button"
            onClick={() => setPaying(true)}
            className="flex min-h-14 flex-1 items-center justify-between rounded-xl bg-[#1E2934] px-4 text-white shadow-lg"
          >
            <span>{inCart === 1 ? "זר אחד" : `${inCart} זרים`} · לתשלום</span>
            <b className="text-lg font-medium tabular-nums">{ils(cartTotal(cart))}</b>
          </button>
          <button
            type="button"
            onClick={() => setCart([])}
            className="min-h-14 rounded-xl border border-border bg-card px-3 text-sm"
          >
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
      <BitPayModal
        open={bitOpen}
        onClose={() => setBitOpen(false)}
        amount={0}
        bitNumber={data.bit.number}
        qrUrl={data.bit.qr_url}
        groupUrl={data.bit.group_url}
        stallName={stall.name}
      />
      {justSold && inCart === 0 && (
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

/** First thing on Friday: what the driver dropped (fix it if it came different), the change in the till, the time, "פתחתי דוכן". */
function OpenStall({
  products,
  dropped,
  busy,
  friday,
  fromDriver,
  onPreview,
  onOpen,
}: {
  products: StallProduct[];
  /** What the driver dropped, or else what he is to drop (the split). */
  dropped: Record<string, number> | null;
  fromDriver: boolean;
  busy: boolean;
  friday: boolean;
  onPreview: () => void;
  onOpen: (counts: Record<string, number>, cash: number | null, at: string) => void;
}) {
  const [cash, setCash] = useState("");
  const [at, setAt] = useState(nowHHMM);
  const cashNum = cashOf(cash);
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
      <Muted>
        {fromDriver
          ? "מה הנהג הוריד. הגיע אחרת? מתקנים רק את מה ששונה"
          : dropped
            ? "מה הנהג אמור להוריד לדוכן. הגיע אחרת? מתקנים רק את מה ששונה"
            : "אין עדיין רשימה לדוכן. כותבים מה הגיע"}
      </Muted>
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
      {diffs.length > 0 && (
        // Plain words: what the list (or the driver) said, and what the seller counted.
        <Warn>
          <div>{fromDriver ? "שונה ממה שהנהג רשם:" : "שונה מהרשימה של מה שאמור להגיע:"}</div>
          {diffs.map((p) => {
            const want = dropped?.[p.id] ?? 0;
            const got = counts[p.id] ?? 0;
            return (
              <div key={p.id}>
                {p.title}: {fromDriver ? "הנהג רשם" : "היה אמור להגיע"} {want}, ספרת {got} ({got > want ? `${got - want} יותר` : `${want - got} פחות`})
              </div>
            );
          })}
        </Warn>
      )}
      <CashField label="קופה פתיחה (עודף)" value={cash} onChange={setCash} />
      <TimeField label="נפתח ב-" value={at} onChange={setAt} />
      <div className="flex-1" />
      {friday ? (
        <Btn disabled={busy || !at || (cashNum !== null && !(cashNum >= 0))} onClick={() => onOpen(counts, cashNum, at)}>
          {busy ? "פותח…" : "פתחתי דוכן"}
        </Btn>
      ) : (
        <>
          <Btn disabled>פותחים את הדוכן בשישי</Btn>
          <button type="button" onClick={onPreview} className="min-h-11 text-sm underline underline-offset-2">
            לראות את מסך המכירה (תצוגה)
          </button>
        </>
      )}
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

/**
 * End of the day: how many of each bouquet are left, the cash in the till and
 * the time. What happens to what is left is not the seller's call: the stalls
 * lead decides it on the closing page. The seller does not see the expected cash.
 */
function CloseStall({
  products,
  dropped,
  sales,
  friday,
  busy,
  onClose,
}: {
  products: StallProduct[];
  dropped: Record<string, number> | null;
  sales: StallSale[];
  friday: boolean;
  busy: boolean;
  onClose: (counts: Record<string, number>, cash: number | null, at: string) => void;
}) {
  const list = useMemo(() => {
    const sold = new Set(sales.flatMap((s) => (s.items ?? []).map((it) => it.productId)));
    return products.filter((p) => (dropped?.[p.id] ?? 0) > 0 || p.initial_stock > 0 || p.stock > 0 || sold.has(p.id));
  }, [products, dropped, sales]);
  const [left, setLeft] = useState<Record<string, number>>(() => Object.fromEntries(list.map((p) => [p.id, Math.max(0, p.stock)])));
  const [cash, setCash] = useState("");
  const [at, setAt] = useState(nowHHMM);
  const cashNum = cashOf(cash);
  return (
    <div className="flex min-h-[60vh] flex-col gap-2.5">
      <Muted>כמה נשאר מכל זר</Muted>
      <Box className="py-1">
        {list.length === 0 && <Muted className="py-2">אין זרים בדוכן</Muted>}
        {list.map((p) => (
          <Line key={p.id}>
            <span className="min-w-0 truncate">{p.title}</span>
            <Stepper label={p.title} value={left[p.id] ?? 0} onChange={(n) => setLeft((c) => ({ ...c, [p.id]: n }))} />
          </Line>
        ))}
      </Box>
      <CashField label="מזומן בקופה (כולל העודף)" value={cash} onChange={setCash} />
      <TimeField label="נסגר ב-" value={at} onChange={setAt} />
      <div className="flex-1" />
      <Btn disabled={!friday || busy || !at || (cashNum !== null && !(cashNum >= 0))} onClick={() => onClose(left, cashNum, at)}>
        {!friday ? "תצוגה: סוגרים בשישי" : busy ? "סוגר…" : "סגרתי דוכן"}
      </Btn>
    </div>
  );
}


/** "העברתי לדוכן אחר": the seller who gives the bouquets logs it (plan 5.4). */
function TransferOut({
  products,
  stalls,
  given,
  friday,
  busy,
  onSave,
}: {
  products: StallProduct[];
  stalls: { id: string; name: string }[];
  given: { id: string; to_stall_id: string; product_id: string; qty: number; created_at: string }[];
  friday: boolean;
  busy: boolean;
  onSave: (to: string, moves: Record<string, number>) => void;
}) {
  const [to, setTo] = useState(stalls[0]?.id ?? "");
  const [moves, setMoves] = useState<Record<string, number>>({});
  const total = Object.values(moves).reduce((a, n) => a + n, 0);
  const nameOf = (id: string) => stalls.find((s) => s.id === id)?.name ?? "דוכן";
  const titleOf = (id: string) => products.find((p) => p.id === id)?.title ?? "זר";
  return (
    <div className="flex min-h-[60vh] flex-col gap-2.5">
      <Box className="flex items-center justify-between gap-2">
        <label htmlFor="transfer-to">לאיזה דוכן</label>
        <select
          id="transfer-to"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="h-10 min-w-0 rounded-[10px] border border-border bg-card px-2 text-[15px]"
        >
          {stalls.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Box>
      <Muted>כמה העברת מכל זר</Muted>
      <Box className="py-1">
        {products.map((p) => (
          <Line key={p.id}>
            <span className="min-w-0 truncate">{p.title}</span>
            <Stepper label={`העברה: ${p.title}`} value={moves[p.id] ?? 0} max={500} onChange={(n) => setMoves((m) => ({ ...m, [p.id]: n }))} />
          </Line>
        ))}
      </Box>
      {given.length > 0 && (
        <Muted>
          כבר נרשם היום: {given.map((g) => `${g.qty} ${titleOf(g.product_id)} ל${nameOf(g.to_stall_id)} (${formatTime(g.created_at)})`).join(" · ")}
        </Muted>
      )}
      <div className="flex-1" />
      <Btn disabled={!friday || busy || !to || total === 0} onClick={() => onSave(to, moves)}>
        {!friday ? "תצוגה: מעבירים בשישי" : busy ? "שומר…" : total > 0 ? `העברתי ${total}` : "העברתי"}
      </Btn>
    </div>
  );
}

/** Closing: one tap to call the folder who picks up the seller and the equipment. */
function FolderCall() {
  const folder = useFolderCall();
  if (!folder) return null;
  return (
    <a
      href={telHref(folder.phone)}
      className="mb-3 flex min-h-12 items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 text-[15px]"
    >
      <span className="truncate">להתקשר ל{folder.name.replace(/ · .*$/, "")} (מקפל)</span>
      <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
    </a>
  );
}
