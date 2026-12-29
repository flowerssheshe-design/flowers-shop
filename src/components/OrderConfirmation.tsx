"use client";

// The customer's order page: one short card (owner, 2026-12-29). What to do now
// comes first and turns green when it was done; the rest opens on a tap.

import { Button } from "@/components/ui/button";
import { buildBitLink, buildWhatsAppLink, cn, formatILS, isBitUrl } from "@/lib/utils";
import { SITE_URL } from "@/lib/constants";
import { orderNumber } from "@/lib/order-number";
import { orderSteps } from "@/lib/order-steps";
import { CANCEL_PATH, CANCEL_TEXT, cancelLinks, formatAddress, formatPhone, sellerDetails } from "@/lib/shop";
import { shortDate } from "@/lib/site-week";
import { MemberAfterOrder } from "@/components/shop/MemberOffer";
import { useSystemSettings } from "@/lib/useSystemSettings";
import type { Order } from "@/types";
import { Check, ChevronDown, Copy, CreditCard, MessageCircle, Printer, Store, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Props = {
  order: Order;
  bitNumber?: string;
  payboxNumber?: string;
  paymentMethod?: string;
  /** The stall the customer chose (null = the shop's general pickup address). */
  pickup?: { name: string; location: string | null } | null;
  /** A guest's order, by its own link: they can open an account that already counts it. */
  joinToken?: string;
};

/** Something done on this phone, kept for whoever comes back to the order. */
function useDone(key: string): [boolean, () => void] {
  const [done, setDone] = useState(false);
  useEffect(() => {
    try {
      setDone(localStorage.getItem(key) === "1");
    } catch {
      // storage unavailable
    }
  }, [key]);
  const mark = useCallback(() => {
    setDone(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // storage unavailable
    }
  }, [key]);
  return [done, mark];
}

export function OrderConfirmation({ order, bitNumber, paymentMethod, pickup, joinToken }: Props) {
  const settings = useSystemSettings();
  const [paidTap, markPaid] = useDone(`order-paid:${order.id}`);
  const [sent, markSent] = useDone(`order-sent:${order.id}`);
  const [more, setMore] = useState(false);
  const effectiveBitNumber = bitNumber ?? settings.bit_number;
  const items = Array.isArray(order.items) ? order.items : [];

  const number = orderNumber(order.id);
  const friday = order.for_friday ? shortDate(order.for_friday) : null;
  const pickupText = pickup ? [pickup.name, formatAddress(pickup.location)].filter(Boolean).join(" – ") : formatAddress(settings.pickup_address);
  const cancelled = order.status === "cancelled";
  const confirmed = order.status === "approved" || order.status === "completed" || order.status === "archived";
  const paysNow = paymentMethod === "bit" || paymentMethod === "paybox";
  const delivery = order.delivery_type === "delivery";

  const waMsg = [
    `שלום! ביצעתי הזמנה חדשה ב"לתת מהלב"${number ? ` (מספר ${number})` : ""}`,
    ``,
    `*שם:* ${order.customer_name} (${order.customer_phone})`,
    `*פריטים:*`,
    ...items.map(
      (it) => `• ${it.title} x${it.qty} — ${formatILS(it.price * it.qty)}`,
    ),
    ``,
    order.delivery_type === "delivery"
      ? `*משלוח:* ${order.delivery_address ?? ""}`
      : `*איסוף עצמי:* ${pickupText}`,
    order.delivery_type === "pickup" && settings.pickup_hours
      ? `*שעות איסוף:* ${settings.pickup_hours}`
      : null,
    friday ? `*לשישי:* ${friday}` : null,
    order.greeting_note ? `*ברכה לכרטיס:* ${order.greeting_note}` : null,
    order.notes ? `*הערות:* ${order.notes}` : null,
    ``,
    `*סה"כ:* *${formatILS(order.total_amount)}*`,
    order.payment_method === "bit"
      ? "תשלום בביט: מצרף/ת כאן צילום מסך של ההעברה."
      : order.payment_method === "paybox"
        ? "תשלום בפייבוקס: מצרף/ת כאן צילום מסך של ההעברה."
        : "אשלם במזומן באיסוף.",
    ``,
    `קישור לאתר: ${SITE_URL}`,
  ]
    .filter((l) => l !== null)
    .join("\n");

  // The order + payment receipt go to the orders manager (falls back to the business WhatsApp).
  const waLink = buildWhatsAppLink(settings.order_approval_phone || settings.whatsapp_number || "", waMsg);
  const bitGroupUrl = (settings.bit_group_url ?? "").trim();
  const bitLink =
    paymentMethod === "bit" && effectiveBitNumber
      ? buildBitLink(effectiveBitNumber, order.total_amount, "תשלום ביט בלתת מהלב")
      : null;

  const steps = orderSteps(order.status, paymentMethod, { paid: paidTap, sent });
  const paid = paidTap || sent;
  // Still something to do here: pay and send, or send a cash order.
  const open = !cancelled && !confirmed;
  const payUrl = paymentMethod === "bit" ? bitGroupUrl || bitLink : null;

  const status = cancelled
    ? "אין מה לשלם. אם כבר שילמתם, כתבו לנו."
    : order.status === "approved"
      ? paysNow
        ? "ההזמנה אושרה. נתראה בשישי!"
        : `ההזמנה אושרה. משלמים ${formatILS(order.total_amount)} במזומן באיסוף.`
      : confirmed
        ? "ההזמנה הושלמה. תודה ושבת שלום!"
        : sent
          ? "תודה! אחרי שנבדוק, האישור יופיע כאן."
          : null;

  return (
    <div className="mx-auto max-w-md space-y-4 p-4 pb-8">
      <section className="rounded-3xl border border-primary/15 bg-card p-5 shadow-sm sm:p-6">
        <header className="text-center">
          <h1 className="brand-serif text-2xl font-bold text-primary">{cancelled ? "ההזמנה בוטלה" : "תודה על ההזמנה!"}</h1>
          {friday && !cancelled && (
            <p className="mt-1 text-muted-foreground">
              {delivery ? "משלוח" : "איסוף"} ביום שישי {friday}
            </p>
          )}
        </header>

        <ol className="mt-5 flex items-start" aria-label="מצב ההזמנה">
          {steps.map((step, i) => (
            <li key={i} className="relative flex flex-1 flex-col items-center gap-1.5 text-center" aria-current={step.active ? "step" : undefined}>
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn("absolute end-1/2 top-4 me-5 h-0.5 w-[calc(100%-2.5rem)] rounded-full transition-colors", step.done ? "bg-primary" : "bg-muted")}
                />
              )}
              <span
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold transition-colors",
                  step.done ? "bg-primary text-primary-foreground" : step.active ? "bg-gold text-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {step.done ? <Check className="h-4 w-4" aria-hidden="true" /> : cancelled ? <X className="h-4 w-4" aria-hidden="true" /> : i + 1}
              </span>
              <span className={cn("text-xs", step.done || step.active ? "font-medium" : "text-muted-foreground")}>
                {step.label}
                {step.done && <span className="sr-only"> בוצע</span>}
              </span>
            </li>
          ))}
        </ol>

        {status && (
          <p role="status" className={cn("mt-5 rounded-xl px-4 py-3 text-center text-sm font-medium", cancelled ? "bg-muted" : "bg-success-soft text-success")}>
            {status}
          </p>
        )}

        {open && (
          <div className="mt-5 space-y-2.5 print:hidden">
            {paymentMethod === "bit" && !bitGroupUrl && effectiveBitNumber && !isBitUrl(effectiveBitNumber) && !paid && <BitNumber value={effectiveBitNumber} />}
            {payUrl && (
              <StepButton
                href={payUrl}
                done={paid}
                now={!paid}
                onClick={markPaid}
                icon={CreditCard}
                label={`תשלום ${formatILS(order.total_amount)} בביט`}
                doneLabel="תשלום בביט"
                className="bg-[#007a7a] hover:bg-[#006666]"
              />
            )}
            {paysNow && !payUrl && <p className="text-center text-sm text-muted-foreground">כתבו לנו בוואטסאפ ונשלח את פרטי התשלום.</p>}
            <StepButton
              href={waLink}
              done={sent}
              now={!payUrl || paid}
              onClick={markSent}
              icon={MessageCircle}
              label={paysNow ? "שליחת צילום התשלום בוואטסאפ" : "שליחת ההזמנה בוואטסאפ"}
              doneLabel={paysNow ? "צילום התשלום" : "שליחת ההזמנה"}
              className="bg-whatsapp text-[#06301f] hover:bg-whatsapp/90"
            />
            {!paysNow && <p className="text-center text-sm text-muted-foreground">משלמים {formatILS(order.total_amount)} במזומן באיסוף.</p>}
          </div>
        )}

        <div className="mt-5 border-t pt-4 text-sm">
          <ul className="space-y-1.5">
            {items.map((it, i) => (
              <li key={`${it.productId}-${i}`} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {it.title} {it.qty > 1 && <span className="text-muted-foreground">×{it.qty}</span>}
                </span>
                <span className="shrink-0 tabular-nums">{formatILS(it.price * it.qty)}</span>
              </li>
            ))}
            {order.delivery_fee > 0 && (
              <li className="flex justify-between gap-3">
                <span>משלוח</span>
                <span className="tabular-nums">{formatILS(order.delivery_fee)}</span>
              </li>
            )}
            <li className="flex justify-between gap-3 text-base font-bold">
              <span>סה״כ</span>
              <span className="tabular-nums text-primary">{formatILS(order.total_amount)}</span>
            </li>
          </ul>
          <p className="mt-2 break-words text-muted-foreground">
            {delivery ? `משלוח ל: ${order.delivery_address ?? ""}` : `איסוף: ${pickupText}`}
            {!delivery && settings.pickup_hours && (
              <>
                {" · "}
                <span className="inline-block">{settings.pickup_hours}</span>
              </>
            )}
          </p>
          {order.greeting_note && <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">ברכה: {order.greeting_note}</p>}
          {order.notes && <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">הערות: {order.notes}</p>}
        </div>
      </section>

      {!cancelled && joinToken && (
        <MemberAfterOrder token={joinToken} name={order.customer_name} />
      )}

      <div className="flex flex-wrap items-center justify-center gap-x-5 text-sm print:hidden">
        <Link href="/?reset=1" replace scroll={false} className={LINK}>
          <Store className="h-4 w-4" aria-hidden="true" />
          חזרה לחנות
        </Link>
        {!open && (
          <a href={waLink} target="_blank" rel="noopener noreferrer" className={LINK}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            לכתוב לנו
          </a>
        )}
        <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} aria-controls="order-more" className={LINK}>
          {cancelled ? "פרטי העסק" : "ביטול ופרטי העסק"}
          <ChevronDown className={cn("h-4 w-4 transition-transform", more && "rotate-180")} aria-hidden="true" />
        </button>
      </div>

      {/* The law asks for the cancelling terms and the seller's details with the order: always printed, on screen one tap away. */}
      <div id="order-more" className={cn("space-y-4 rounded-2xl border bg-card p-5 text-sm text-muted-foreground print:block", !more && "hidden")}>
        {number && (
          <p>
            מספר הזמנה: <b className="text-foreground">{number}</b>
          </p>
        )}
        {!cancelled && (
          <section aria-label={CANCEL_TEXT.title} className="space-y-1.5">
            <h2 className="font-semibold text-foreground">{CANCEL_TEXT.title}</h2>
            <p>{CANCEL_TEXT.how}</p>
            {order.status === "pending_payment" && <p>{CANCEL_TEXT.pending}</p>}
            {order.status === "approved" && <p>{CANCEL_TEXT.approved}</p>}
            <p>{CANCEL_TEXT.problem}</p>
            <ul className="flex flex-wrap gap-x-4">
              {cancelLinks(settings, number).map((l) => (
                <li key={l.kind}>
                  <a href={l.href} className={LINK}>
                    {l.label}
                  </a>
                </li>
              ))}
              <li>
                <Link href={CANCEL_PATH} className={LINK}>
                  כל תנאי הביטול
                </Link>
              </li>
            </ul>
          </section>
        )}
        <section aria-label="פרטי העסק">
          <h2 className="font-semibold text-foreground">פרטי העסק</h2>
          <dl className="mt-1.5 space-y-1">
            {sellerDetails(settings).map((d) => (
              <div key={d.label} className="flex flex-wrap gap-x-2">
                <dt>{d.label}:</dt>
                <dd className="text-foreground" dir={d.ltr ? "ltr" : undefined}>
                  {d.href ? <a href={d.href}>{d.value}</a> : d.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <button type="button" onClick={() => window.print()} className={cn(LINK, "print:hidden")}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          הדפסת ההזמנה
        </button>
      </div>
    </div>
  );
}

const LINK = "inline-flex min-h-11 items-center gap-1.5 text-primary underline-offset-4 hover:underline";

/** One thing to do: filled when it is its turn, green with a check once it was tapped (and can be tapped again). */
function StepButton({
  href,
  done,
  now,
  onClick,
  icon: Icon,
  label,
  doneLabel,
  className,
}: {
  href: string;
  done: boolean;
  now: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
  doneLabel: string;
  className: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      className={cn(
        "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        done ? "bg-success-soft text-success" : now ? cn("text-white", className) : "border border-border bg-background text-foreground hover:bg-muted",
      )}
    >
      {done ? <Check className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />}
      {done ? doneLabel : label}
      {done && <span className="text-sm font-normal underline underline-offset-4">לפתוח שוב</span>}
    </a>
  );
}

function BitNumber({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span>
        מספר לביט:{" "}
        <bdi dir="ltr" className="font-semibold tabular-nums">
          {formatPhone(value)}
        </bdi>
      </span>
      <Button
        type="button"
        variant="ghost"
        className="h-11 px-3"
        onClick={() => {
          navigator.clipboard
            .writeText(value)
            .then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => {});
        }}
      >
        <Copy className="h-4 w-4" aria-hidden="true" />
        {copied ? "הועתק" : "העתקה"}
      </Button>
    </div>
  );
}
