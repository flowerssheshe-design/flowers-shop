"use client";

// Every customer order of this Friday, for the ops manager (owner, 2026-12-29):
// what is in it, from which stall or with which courier, where it is, and a call
// or a message. Only to follow: the seller marks a pickup and a handoff to the
// courier, the courier marks a delivery, the orders manager approves a payment.

import * as React from "react";
import { MessageCircle, Navigation, Phone, Truck } from "lucide-react";
import { Muted, Quiet, ils } from "@/components/staff/ui/kit";
import { OpenRow } from "@/components/staff/ui/OpenRow";
import { Some } from "@/components/staff/ui/Some";
import { cn } from "@/lib/utils";
import { phoneMatches } from "@/lib/customer-phone";
import { ORDER_STATE, sortOrders, type DeskOrder, type OrderState } from "@/lib/staff/work/friday";
import { telLink, wazeLink, whatsappLink } from "@/lib/staff/work/links";

export type Courier = { name: string; phone: string | null } | null;

const stateTone = (s: OrderState) => (s === "done" || s === "courier" ? "text-success" : s === "open" ? "text-attention-ink" : "text-muted-foreground");
const stateText = (o: DeskOrder) => ORDER_STATE[o.state][o.delivery ? 1 : 0];
const DOT: Record<OrderState, string> = { open: "bg-attention-ink", waiting: "bg-sand", courier: "bg-primary", done: "bg-success" };

/** Where the order is: a coloured dot and a few words. */
const OrderMark = ({ order }: { order: DeskOrder }) => (
  <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-sm", stateTone(order.state))}>
    <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", DOT[order.state])} />
    {stateText(order)}
  </span>
);

/** Who takes the deliveries, with a call; or that nobody was chosen. */
function CourierLine({ courier }: { courier: Courier }) {
  return (
    <div className="flex min-h-11 items-center gap-2">
      <Truck className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
      {courier ? (
        <span className="min-w-0 flex-1 truncate">
          <span className="text-muted-foreground">שליח: </span>
          {courier.name}
        </span>
      ) : (
        <span className="min-w-0 flex-1 text-attention-ink">עוד לא נבחר שליח לשישי הזה</span>
      )}
      {courier?.phone && (
        <a href={telLink(courier.phone)} aria-label={`להתקשר לשליח ${courier.name}`} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-black/5">
          <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

const ROUND = "inline-flex min-h-11 items-center gap-1.5 rounded-full bg-secondary px-3.5 text-sm";
export function OpsOrders({ orders, courier, stalls }: { orders: DeskOrder[]; courier: Courier; stalls: { id: string; name: string }[] }) {
  /** Groups the manager opened or closed; the rest follow the number of orders. */
  const [groups, setGroups] = React.useState<Record<string, boolean>>({});
  const [open, setOpen] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const stallName = (id: string | null) => stalls.find((s) => s.id === id)?.name ?? null;

  if (orders.length === 0) return <Quiet>אין עדיין הזמנות לשישי הזה</Quiet>;

  const word = q.trim();
  const sorted = sortOrders(orders);
  // Needs someone to act: not paid yet, or a pickup nobody knows from where.
  const care = (o: DeskOrder) => o.state === "open" || (o.state === "waiting" && !o.delivery && !stallName(o.stall_id));
  const attention = sorted.filter(care);
  const done = sorted.filter((o) => o.state === "done");
  const pickups = sorted.filter((o) => !o.delivery);
  const deliveries = sorted.filter((o) => o.delivery);
  const byStall = stalls.map((s) => ({ stall: s, list: pickups.filter((o) => o.stall_id === s.id) })).filter((g) => g.list.length > 0);
  const atStalls = deliveries.filter((o) => o.state === "waiting");
  const onWay = deliveries.filter((o) => o.state === "courier");
  // A few orders: everything is open. Many: only the counts, a tap opens a stall.
  const few = orders.length - done.length <= 6;

  const row = (o: DeskOrder, mark = false) => {
    const wa = whatsappLink(o.customer_phone, `היי ${o.customer_name.split(" ")[0]}, `);
    const stall = stallName(o.stall_id);
    const items = o.items.map((i) => `${i.qty > 1 ? `${i.qty} ` : ""}${i.title}`).join(", ");
    const opened = open === o.id;
    return (
      <OpenRow
        key={o.id}
        title={o.customer_name}
        sub={opened ? <span className="whitespace-normal">{items}</span> : items}
        end={mark ? <OrderMark order={o} /> : undefined}
        open={opened}
        onToggle={() => setOpen(opened ? null : o.id)}
      >
        <div className="flex flex-col gap-2 text-[15px]">
          {o.delivery ? (
            <p>
              {o.address ?? "אין כתובת"}
              {stall && <span className="block text-sm text-muted-foreground">יוצא מ{stall}</span>}
            </p>
          ) : (
            <p className={cn(!stall && "text-attention-ink")}>{stall ? `אוספים מ${stall}` : "לא נקבע מאיזה דוכן אוספים"}</p>
          )}
          {o.collect > 0 && o.state !== "done" && <p className="font-medium">לקבל {ils(o.collect)} במזומן</p>}
          {o.notes && <p className="text-muted-foreground">הערה: {o.notes}</p>}
          {o.state === "open" && <Muted>מחכה לאישור תשלום של אחראי ההזמנות.</Muted>}
          <div className="flex flex-wrap gap-2">
            {o.customer_phone && (
              <a href={telLink(o.customer_phone)} className={ROUND}>
                <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
                להתקשר
              </a>
            )}
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={ROUND}>
                <MessageCircle className="h-[18px] w-[18px]" aria-hidden="true" />
                וואטסאפ
              </a>
            )}
            {o.address && o.state !== "done" && (
              <a href={wazeLink(o.address)} target="_blank" rel="noopener noreferrer" className={ROUND}>
                <Navigation className="h-[18px] w-[18px]" aria-hidden="true" />
                ניווט
              </a>
            )}
          </div>
        </div>
      </OpenRow>
    );
  };

  const group = (key: string, title: React.ReactNode, end: React.ReactNode, list: DeskOrder[], auto = few) => {
    const on = list.length > 0 && (groups[key] ?? auto);
    return (
      <OpenRow key={key} title={title} end={end} open={on} onToggle={list.length > 0 ? () => setGroups((g) => ({ ...g, [key]: !on })) : undefined}>
        <div className="-mb-3 border-s-2 border-line ps-3">
          <Some list={list} row={(o) => row(o)} />
        </div>
      </OpenRow>
    );
  };
  const head = (title: string, n: number, total: number, verb: string) => (
    <h3 className="flex items-baseline justify-between gap-2 pt-4 [font-family:inherit]">
      <span className="font-medium">{title}</span>
      <span className={cn("text-sm tabular-nums", n === total ? "text-success" : "text-muted-foreground")}>{n === total ? `כולן ${verb} ✓` : `${n} מתוך ${total} ${verb}`}</span>
    </h3>
  );

  const found = word ? sorted.filter((o) => o.customer_name.includes(word) || phoneMatches(o.customer_phone, word)) : [];
  const gone = (list: DeskOrder[]) => list.filter((o) => o.state === "done").length;
  return (
    <div>
      {orders.length > 8 && (
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="חיפוש לפי שם או טלפון"
          aria-label="חיפוש הזמנה"
          className="h-11 w-full rounded-[10px] border border-input bg-white px-3 text-base outline-none placeholder:text-muted-foreground focus:border-primary"
        />
      )}
      {word ? (
        <div className="pt-1">
          {found.length === 0 && <Quiet>לא נמצאה הזמנה</Quiet>}
          <Some key={word} list={found} row={(o) => row(o, true)} />
        </div>
      ) : (
        <>
          {attention.length > 0 &&
            group("care", <span className="text-attention-ink">צריך לבדוק</span>, <span className="text-attention-ink">{attention.length}</span>, attention, attention.length <= 4)}
          {pickups.length > 0 && (
            <section aria-label="איסוף עצמי">
              {head("איסוף עצמי", gone(pickups), pickups.length, "נאספו")}
              {byStall.map(({ stall, list }) => {
                const wait = list.filter((o) => o.state === "waiting");
                return group(stall.id, stall.name, wait.length > 0 ? `${wait.length} מחכות` : list.every((o) => o.state === "done") ? <span className="text-success">✓</span> : null, wait);
              })}
            </section>
          )}
          {deliveries.length > 0 && (
            <section aria-label="משלוחים">
              {head("משלוחים", gone(deliveries), deliveries.length, "נמסרו")}
              {gone(deliveries) < deliveries.length && <CourierLine courier={courier} />}
              {atStalls.length > 0 && group("wait", "מחכים לשליח", atStalls.length, atStalls)}
              {onWay.length > 0 && group("way", "בדרך ללקוח", onWay.length, onWay)}
            </section>
          )}
          {done.length > 0 && <div className="mt-3 border-t border-line">{group("done", <span className="text-success">הגיעו ללקוחות ✓</span>, done.length, done, false)}</div>}
        </>
      )}
    </div>
  );
}
