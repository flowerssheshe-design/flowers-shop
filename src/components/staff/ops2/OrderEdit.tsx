"use client";

// An order is changed right where it is read (owner, 2026-12-28), by an owner and
// by the orders manager (who doesn't change the price or a finished order): every field saves by itself, and the last change is one tap back.
// Changes of one order go to the server one after the other, so the bouquets
// that are held for it are never moved twice at once.

import * as React from "react";
import { MessageCircle, Phone, Plus } from "lucide-react";
import { MoneyField, SaveNote, useAutosave } from "@/components/staff/ui/autosave";
import { Chip, Muted, Segmented, Stepper, ils } from "@/components/staff/ui/kit";
import { useUndo } from "@/components/staff/ui/UndoBar";
import { opsFetch } from "@/lib/staff/ops/client";
import { PAYMENT_LABELS } from "@/lib/staff/ops/labels";
import { isDelivery } from "@/lib/staff/ops/orders";
import type { StaffOrder } from "@/lib/staff/ops/types";
import { cn } from "@/lib/utils";

type Stall = { id: string; name: string; is_pickup_point: boolean; is_delivery_point: boolean };
type Product = { id: string; title: string; price: number };
/** `total`: the order's price at the time, sent back only by "ביטול" (a price set by hand returns with it). */
type Bouquets = { items: { productId: string; qty: number }[]; total: number | null };
type Place = { how: "pickup" | "delivery"; stall: string | null; address: string; total: number | null };

const LINE = "border-b border-line py-1.5 last:border-b-0";
const HEAD = "font-sans text-sm text-muted-foreground";
const INPUT = "min-h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground";

export function OrderEdit({
  order: o,
  stalls,
  onPatch,
  owner = true,
  whatsApp,
}: {
  order: StaffOrder;
  stalls: Stall[];
  onPatch: (o: StaffOrder) => void;
  owner?: boolean;
  /** A ready message to the customer, beside the phone. */
  whatsApp?: { href: string; label: string } | null;
}) {
  const undo = useUndo();
  const latest = React.useRef(o);
  latest.current = o;
  const line = React.useRef<Promise<unknown>>(Promise.resolve());

  const send = React.useCallback(
    (body: Record<string, unknown>) => {
      const run = async () => {
        const res = await opsFetch<{ order: StaffOrder }>(`/api/staff/orders/${latest.current.id}/edit`, { method: "PATCH", body });
        const was = latest.current;
        // The answer is the order's row only: these stay as loaded.
        const next = { ...res.order, source: was.source, link: was.link, no_messages: was.no_messages, approved_by_name: was.approved_by_name };
        latest.current = next;
        onPatch(next);
      };
      const mine = line.current.then(run, run);
      line.current = mine.catch(() => undefined);
      return mine;
    },
    [onPatch],
  );

  // Bouquets, price and pickup change only while the order counts; its week or the order itself may be closed.
  const open = o.status === "pending_payment" || o.status === "approved";
  const locked = owner ? o.status === "cancelled" || o.status === "archived" : !open;
  const readOnly = !owner && !open;

  return (
    <div className="space-y-6">
      {undo.item && (
        <div role="status" className="sticky -top-4 z-10 -mx-4 flex min-h-11 items-center justify-between gap-3 bg-primary px-4 text-[15px] text-white">
          <span className="min-w-0 truncate">{undo.item.text}</span>
          <button type="button" disabled={undo.busy} onClick={() => void undo.undo()} className="min-h-11 shrink-0 px-2 font-medium underline underline-offset-2">
            {undo.busy ? "מבטל…" : "ביטול"}
          </button>
        </div>
      )}

      <section>
        <TextRow label="שם" readOnly={readOnly} value={o.customer_name} undo={undo} check={(v) => (v.length < 2 ? "כתבו שם" : null)} save={(v) => send({ customer_name: v })} />
        <TextRow
          label="טלפון"
          readOnly={readOnly}
          value={o.customer_phone}
          tel
          undo={undo}
          check={(v) => (v.replace(/\D/g, "").length < 9 ? "מספר הטלפון קצר מדי" : null)}
          save={(v) => send({ customer_phone: v })}
          end={
            o.customer_phone && (
              <span className="flex shrink-0 gap-1.5">
                {whatsApp && (
                  <a href={whatsApp.href} target="_blank" rel="noopener noreferrer" aria-label={whatsApp.label} title={whatsApp.label} className="inline-flex size-11 items-center justify-center rounded-full bg-secondary">
                    <MessageCircle className="size-4" aria-hidden="true" />
                  </a>
                )}
                <a href={`tel:${o.customer_phone}`} aria-label={`חיוג ל${o.customer_name}`} className="inline-flex size-11 items-center justify-center rounded-full bg-secondary">
                  <Phone className="size-4" aria-hidden="true" />
                </a>
              </span>
            )
          }
        />
      </section>

      {locked ? (
        <LockedOrder o={o} owner={owner} />
      ) : (
        <>
          <BouquetsPart o={o} owner={owner} send={send} undo={undo} />
          <PlacePart o={o} stalls={stalls} send={send} undo={undo} />
        </>
      )}

      <section>
        <TextRow label="ברכה" long readOnly={readOnly} value={o.greeting_note ?? ""} undo={undo} save={(v) => send({ greeting_note: v })} />
        <TextRow label="הערה" long readOnly={readOnly} value={o.notes ?? ""} undo={undo} save={(v) => send({ notes: v })} />
      </section>
    </div>
  );
}

type Undo = Pick<ReturnType<typeof useUndo>, "show">;
type Send = (body: Record<string, unknown>) => Promise<unknown>;

function TextRow({
  label,
  value,
  save,
  check,
  undo,
  tel,
  long,
  end,
  readOnly,
}: {
  label: string;
  value: string;
  save: (v: string) => Promise<unknown>;
  check?: (v: string) => string | null;
  undo: Undo;
  tel?: boolean;
  long?: boolean;
  end?: React.ReactNode;
  readOnly?: boolean;
}) {
  const field = useAutosave<string>({
    value,
    delay: 1200,
    undo,
    undoText: () => `${label}: נשמר ✓`,
    save: async (raw) => {
      const v = raw.trim();
      const wrong = check?.(v);
      if (wrong) throw new Error(wrong);
      await save(v);
    },
  });
  const shared = { "aria-label": label, value: field.value, onBlur: field.leave, readOnly };
  return (
    <div className={LINE}>
      <div className="flex items-center gap-3">
        <span className="w-14 shrink-0 text-sm text-muted-foreground">{label}</span>
        {long ? (
          <textarea
            {...shared}
            rows={Math.min(5, Math.max(1, field.value.split("\n").length, Math.ceil(field.value.length / 32)))}
            placeholder="אין"
            onChange={(e) => field.set(e.target.value)}
            className={cn(INPUT, "resize-none py-2.5 leading-6")}
          />
        ) : (
          <input
            {...shared}
            inputMode={tel ? "tel" : undefined}
            dir={tel ? "ltr" : undefined}
            autoComplete="off"
            onChange={(e) => field.set(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={cn(INPUT, tel && "text-right tabular-nums")}
          />
        )}
        {end}
      </div>
      {field.status === "error" && <SaveNote field={field} />}
    </div>
  );
}

function BouquetsPart({ o, owner, send, undo }: { o: StaffOrder; owner: boolean; send: Send; undo: Undo }) {
  const [products, setProducts] = React.useState<Product[] | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [loadError, setLoadError] = React.useState(false);

  const bouquets = useAutosave<Bouquets>({
    value: { items: o.items.map((i) => ({ productId: i.productId, qty: i.qty })), total: o.total_amount },
    save: (v) => send({ items: v.items.filter((i) => i.qty > 0), ...(v.total !== null ? { total_amount: v.total } : {}) }),
    undo,
    undoText: () => "הזרים: נשמר ✓",
  });
  const price = useAutosave<number | null>({
    value: o.total_amount,
    delay: 1200,
    save: async (v) => {
      if (v === null) throw new Error("כתבו מחיר");
      await send({ total_amount: v });
    },
    undo,
    undoText: (v) => `המחיר: ${ils(v)} ✓`,
  });
  const payment = useAutosave<StaffOrder["payment_method"]>({
    value: o.payment_method,
    save: (v) => (v ? send({ payment_method: v }) : Promise.resolve()),
    undo: o.payment_method ? undo : undefined,
    undoText: (v) => `תשלום ב${v ? PAYMENT_LABELS[v] : ""} ✓`,
  });

  const rows = bouquets.value.items;
  const known = new Map<string, { title: string; price: number }>([
    ...(products ?? []).map((p): [string, { title: string; price: number }] => [p.id, p]),
    ...o.items.map((i): [string, { title: string; price: number }] => [i.productId, i]),
  ]);
  const count = rows.reduce((a, i) => a + i.qty, 0);
  const setQty = (id: string, qty: number) =>
    bouquets.set({ items: rows.some((i) => i.productId === id) ? rows.map((i) => (i.productId === id ? { ...i, qty } : i)) : [...rows, { productId: id, qty }], total: null });

  function openAdd() {
    setAdding((v) => !v);
    if (products) return;
    setLoadError(false);
    opsFetch<{ products: Product[] }>("/api/staff/orders/manual?q=")
      .then((r) => setProducts(r.products))
      .catch(() => setLoadError(true));
  }
  const more = (products ?? []).filter((p) => !rows.some((i) => i.productId === p.id && i.qty > 0));

  return (
    <section>
      <h3 className={HEAD}>זרים</h3>
      {rows.map((i) => {
        const p = known.get(i.productId);
        return (
          <div key={i.productId} className={cn(LINE, "flex items-center justify-between gap-2")}>
            <span className={cn("min-w-0", i.qty === 0 && "text-muted-foreground line-through")}>
              <span className="block break-words">{p?.title ?? "זר"}</span>
              <span className="block text-sm text-muted-foreground">{ils(p?.price ?? 0)}</span>
            </span>
            {/* An order keeps at least one bouquet. */}
            <Stepper label={`כמה ${p?.title ?? "זרים"}`} value={i.qty} min={count - i.qty > 0 ? 0 : 1} max={100} onChange={(n) => setQty(i.productId, n)} />
          </div>
        );
      })}
      <button type="button" aria-label="הוספת זר להזמנה" aria-expanded={adding} onClick={openAdd} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <Plus className="size-4" aria-hidden="true" />
        זר נוסף
      </button>
      {bouquets.status === "error" && <SaveNote field={bouquets} />}
      {price.status === "error" && <SaveNote field={price} />}
      {adding &&
        (loadError ? (
          <button type="button" onClick={() => { setAdding(false); openAdd(); }} className="min-h-11 text-sm text-attention-ink underline underline-offset-2">
            הזרים לא נטענו. לנסות שוב
          </button>
        ) : !products ? (
          <Muted>טוען…</Muted>
        ) : more.length === 0 ? (
          <Muted>כל הזרים כבר בהזמנה</Muted>
        ) : (
          <div className="flex flex-wrap gap-x-1.5">
            {more.map((p) => (
              <Chip key={p.id} on={false} onClick={() => { setQty(p.id, 1); setAdding(false); }}>
                {p.title} · {ils(p.price)}
              </Chip>
            ))}
          </div>
        ))}
      <div className="mt-1 flex min-h-[52px] items-center justify-between gap-2 border-t border-line pt-2">
        <span>
          <span className="block font-medium">סך הכול</span>
          {o.delivery_fee > 0 && <span className="block text-sm text-muted-foreground">כולל {ils(o.delivery_fee)} משלוח</span>}
        </span>
        {owner ? (
          <MoneyField label="מחיר ההזמנה" field={price} />
        ) : (
          <span className="text-lg font-medium tabular-nums">
            {ils(o.total_amount)}
            {o.payment_method && <span className="text-sm font-normal text-muted-foreground"> · {PAYMENT_LABELS[o.payment_method]}</span>}
          </span>
        )}
      </div>
      {owner && (
        <div className="mt-3">
          <Segmented
            label="אמצעי תשלום"
            value={payment.value ?? ""}
            onChange={(k) => k && k !== payment.value && payment.set(k, true)}
            options={(["bit", "paybox", "cash"] as const).map((k): { key: "bit" | "paybox" | "cash" | ""; label: string } => ({ key: k, label: PAYMENT_LABELS[k] }))}
          />
        </div>
      )}
      {payment.status === "error" && <SaveNote field={payment} />}
    </section>
  );
}

function PlacePart({ o, stalls, send, undo }: { o: StaffOrder; stalls: Stall[]; send: Send; undo: Undo }) {
  /** "משלוח" was tapped and there is no address yet: nothing is saved before it is written. */
  const [asking, setAsking] = React.useState(false);
  const server: Place = { how: isDelivery(o) ? "delivery" : "pickup", stall: o.pickup_stall_id, address: o.delivery_address ?? "", total: o.total_amount };
  const now = React.useRef(server);
  now.current = server;
  const place = useAutosave<Place>({
    value: server,
    delay: 1200,
    undo,
    undoText: (v) => (v.how === "delivery" ? "משלוח: נשמר ✓" : "איסוף: נשמר ✓"),
    save: async (v) => {
      const address = v.address.trim();
      if (v.how === "delivery" && address.length < 3) throw new Error("כתבו כתובת למשלוח");
      const was = now.current;
      const moved = v.how !== was.how || v.stall !== was.stall;
      await send({
        ...(moved ? { fulfillment: v.how, ...(v.stall ? { pickup_stall_id: v.stall } : {}) } : {}),
        ...(v.how === "delivery" ? { delivery_address: address } : {}),
        ...(moved && v.total !== null ? { total_amount: v.total } : {}),
      });
      setAsking(false);
    },
  });
  const v = place.value;
  const delivery = asking || v.how === "delivery";
  // The order's own stall stays in the list even if it stopped being a pickup point.
  const pickups = stalls.filter((s) => s.is_pickup_point || (server.how === "pickup" && s.id === o.pickup_stall_id));
  const points = stalls.filter((s) => s.is_delivery_point);

  function toPickup(stall: string) {
    setAsking(false);
    if (v.how !== "pickup" || v.stall !== stall) place.set({ ...v, how: "pickup", stall, total: v.how === "pickup" ? v.total : null }, true);
  }

  function toDelivery() {
    if (v.how === "delivery") return;
    if (v.address.trim().length >= 3) place.set({ ...v, how: "delivery", total: null }, true);
    else setAsking(true);
  }

  return (
    <section>
      <h3 className={cn(HEAD, "mb-1.5")}>איך מקבלים</h3>
      <PlacePicker value={delivery ? "delivery" : v.stall ?? ""} stalls={pickups} onChange={(k) => (k === "delivery" ? toDelivery() : toPickup(k))} />
      {delivery && (
        <div className="flex items-center gap-3">
          <span className="w-14 shrink-0 text-sm text-muted-foreground">כתובת</span>
          <input
            autoFocus={asking}
            aria-label="כתובת למשלוח"
            placeholder="רחוב, מספר ועיר"
            autoComplete="off"
            value={v.address}
            onChange={(e) => place.set({ ...v, how: "delivery", address: e.target.value, total: v.how === "delivery" ? v.total : null })}
            onBlur={place.leave}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={INPUT}
          />
        </div>
      )}
      {v.how === "delivery" && points.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-1.5" role="group" aria-label="מאיפה השליח לוקח">
          <span className="text-sm text-muted-foreground">השליח לוקח מ</span>
          {points.map((s) => (
            <Chip key={s.id} on={v.stall === s.id} onClick={() => v.stall !== s.id && place.set({ ...v, stall: s.id }, true)}>
              {s.name}
            </Chip>
          ))}
        </div>
      )}
      {place.status === "error" && <SaveNote field={place} />}
    </section>
  );
}

/** "איסוף · פינתי" for each stall and "משלוח": one bar, or pills when there are many stalls. */
export function PlacePicker({ value, stalls, onChange }: { value: string; stalls: Pick<Stall, "id" | "name">[]; onChange: (k: string) => void }) {
  const options = [...stalls.map((s) => ({ key: s.id, label: s.name.replace(/^דוכן\s+/, "") })), { key: "delivery", label: "משלוח" }];
  if (stalls.length <= 2) {
    return <Segmented label="איסוף או משלוח" value={value} onChange={onChange} options={options.map((x) => (x.key === "delivery" ? x : { ...x, label: `איסוף · ${x.label}` }))} />;
  }
  return (
    <div className="flex flex-wrap gap-x-1.5" role="group" aria-label="איסוף או משלוח">
      {options.map((x) => (
        <Chip key={x.key} on={value === x.key} onClick={() => onChange(x.key)}>
          {x.label}
        </Chip>
      ))}
    </div>
  );
}

/** A cancelled order, or one whose week closed: what it had, to read. */
function LockedOrder({ o, owner }: { o: StaffOrder; owner: boolean }) {
  return (
    <section className="text-[15px]">
      {o.items.map((i) => (
        <p key={i.productId} className={cn(LINE, "flex min-h-11 items-center justify-between gap-2")}>
          <span>
            {i.title} <span className="text-muted-foreground">×{i.qty}</span>
          </span>
          <span className="tabular-nums">{ils(i.qty * i.price)}</span>
        </p>
      ))}
      <p className="flex min-h-11 items-center justify-between font-medium">
        <span>
          סך הכול{o.payment_method && <span className="font-normal text-muted-foreground"> · {PAYMENT_LABELS[o.payment_method]}</span>}
        </span>
        <span className="tabular-nums">{ils(o.total_amount)}</span>
      </p>
      <Muted>
        {isDelivery(o) ? `משלוח · ${o.delivery_address ?? "בלי כתובת"} · ` : ""}
        {o.status === "cancelled" ? (owner ? "כדי לשנות זרים או מחיר, קודם משחזרים את ההזמנה." : "ההזמנה בוטלה. רק הבעלים יכולים לשחזר אותה.") : o.status === "archived" ? "השבוע נסגר, לכן הזרים והמחיר כבר לא משתנים." : "ההזמנה כבר נמסרה."}
      </Muted>
    </section>
  );
}
