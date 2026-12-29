"use client";

// The order's details on one short page: how to get it, who, how to pay.
// A greeting or a note opens only when wanted; the total is on the button.

import { useState } from "react";
import { Gift, Loader2, MapPin, MessageSquare, Store as StoreIcon, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PrivacyNotice } from "@/components/legal/PrivacyNotice";
import { PHONE_PROBLEM_TEXT, phoneProblem } from "@/lib/customer-phone";
import { formatAddress } from "@/lib/shop";
import { formatILS } from "@/lib/utils";
import { useSystemSettings } from "@/lib/useSystemSettings";
import type { CartItem, DeliveryType } from "@/types";

export type PickupPoint = { id: string; name: string; location: string | null; stock: Record<string, number> };

export type CheckoutDialogProps = {
  cartItems: CartItem[];
  subtotal: number;
  deliveryType: DeliveryType;
  setDeliveryType: (d: DeliveryType) => void;
  name: string;
  setName: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  address: string;
  setAddress: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
  greetingNote: string;
  setGreetingNote: (v: string) => void;
  canSubmit: boolean;
  /** What still has to be filled before sending, shown when the customer presses send. */
  missing: string[];
  submitOrder: () => void;
  submitting: boolean;
  submitError: string | null;
  discountPercent: number;
  onBackToCart: () => void;
  paymentMethod: string;
  setPaymentMethod: (v: "bit" | "paybox" | "cash" | "") => void;
  pickupPoints: PickupPoint[];
  pickupStallId: string;
  setPickupStallId: (id: string) => void;
  /** Per pickup point: the bouquet it is short of for this cart, or null. */
  stallShort: Record<string, string | null>;
  /** Friday, and the owner turned this option off for today. */
  pickupClosed: boolean;
  deliveryClosed: boolean;
  /** Every stall is closed on Friday: no orders at all. */
  orderingClosed: boolean;
  /** Friday: the stalls opened and closed again. */
  stallsDone: boolean;
  stallsPickupClosed: boolean;
  /** "שישי 19.12": the Friday the order is for. */
  fridayLabel: string | null;
  /** Guests only: opens the login. */
  onLogin?: () => void;
};

/** Two or more choices side by side: a thin line around, darker when chosen. */
function Choice({ on, disabled, onClick, icon: Icon, title, sub }: { on: boolean; disabled?: boolean; onClick: () => void; icon?: typeof Truck; title: string; sub: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-14 items-center gap-3 rounded-xl border px-4 py-2.5 text-start transition disabled:cursor-not-allowed disabled:opacity-45 ${
        on ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-primary/20 bg-card hover:bg-accent"
      }`}
    >
      {Icon && <Icon className={`h-5 w-5 shrink-0 ${on ? "text-primary" : "text-muted-foreground"}`} aria-hidden="true" />}
      <span className="min-w-0">
        <span className="block font-medium leading-snug">{title}</span>
        <span className="block text-sm text-muted-foreground">{sub}</span>
      </span>
    </button>
  );
}

/** After pressing send: a red star by what still has to be filled. */
function Star({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="ms-1 font-sans text-base font-bold leading-none text-destructive">
      <span aria-hidden="true">*</span>
      <span className="sr-only">חובה</span>
    </span>
  );
}

const BAD = "border-destructive focus-visible:ring-destructive";

const GROUP = "brand-serif mb-3 text-lg font-bold text-primary";

export function CheckoutDialog({
  cartItems,
  subtotal,
  deliveryType,
  setDeliveryType,
  name,
  setName,
  phone,
  setPhone,
  address,
  setAddress,
  notes,
  setNotes,
  greetingNote,
  setGreetingNote,
  canSubmit,
  missing,
  submitOrder,
  submitting,
  submitError,
  discountPercent,
  onBackToCart,
  paymentMethod,
  setPaymentMethod,
  pickupPoints,
  pickupStallId,
  setPickupStallId,
  stallShort,
  pickupClosed,
  deliveryClosed,
  orderingClosed,
  stallsDone,
  stallsPickupClosed,
  fridayLabel,
  onLogin,
}: CheckoutDialogProps) {
  const settings = useSystemSettings();
  const deliveryPrice = Number(settings.delivery_fee ?? 0) || 0;
  const delivery = deliveryType === "delivery";
  const total = subtotal + (delivery ? deliveryPrice : 0);
  // Set when the customer pressed send with something missing.
  const [triedSend, setTriedSend] = useState(false);
  const [withGreeting, setWithGreeting] = useState(false);
  const [withNotes, setWithNotes] = useState(false);
  const onlyPoint = pickupPoints.length === 1 ? pickupPoints[0] : null;

  const phoneIssue = phoneProblem(phone);
  const empty = {
    stall: !delivery && pickupPoints.length > 1 && pickupStallId === "",
    address: delivery && address.trim().length < 4,
    name: name.trim().length < 2,
    phone: phoneIssue !== null,
    pay: paymentMethod === "",
  };
  const bad = (k: keyof typeof empty) => triedSend && empty[k];

  function send() {
    if (canSubmit) return submitOrder();
    setTriedSend(true);
    // Straight to the first one missing, in the page's order.
    const id = empty.stall ? "co-stall" : empty.address ? "co-address" : empty.name ? "co-name" : empty.phone ? "co-phone" : empty.pay ? "co-pay" : null;
    const el = id ? document.getElementById(id) : null;
    if (el instanceof HTMLInputElement) el.focus();
    else el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  return (
    <DialogContent className="flex max-w-lg flex-col gap-0 overflow-hidden p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
      <DialogHeader>
        <DialogTitle>{fridayLabel ? `ההזמנה ל${fridayLabel}` : "פרטי ההזמנה"}</DialogTitle>
      </DialogHeader>

      <div className="flex-1 space-y-7 overflow-y-auto px-5 py-5">
        <section>
          <h3 id="co-how" className={GROUP}>
            איך תקבלו את הפרחים?
          </h3>
          <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-labelledby="co-how">
            <Choice on={!delivery} disabled={pickupClosed} onClick={() => setDeliveryType("pickup")} icon={StoreIcon} title="איסוף" sub="חינם" />
            <Choice on={delivery} disabled={deliveryClosed} onClick={() => setDeliveryType("delivery")} icon={Truck} title="משלוח" sub={formatILS(deliveryPrice)} />
          </div>

          {(pickupClosed || deliveryClosed) && (
            <p className="mt-3 rounded-lg bg-warning-soft p-2.5 text-sm text-warning-ink">
              {orderingClosed
                ? stallsDone
                  ? "הדוכנים נסגרו להיום, ולכן לא ניתן להזמין כרגע."
                  : "לא ניתן להזמין מהאתר כרגע: היום (שישי) אין הזמנות לאיסוף או למשלוח."
                : pickupClosed && stallsPickupClosed
                  ? "דוכני האיסוף נסגרו להיום, רק משלוחים."
                  : pickupClosed
                    ? "כרגע אין איסוף עצמי מהאתר, רק משלוחים."
                    : "היום (שישי) אין משלוחים, רק איסוף עצמי."}
            </p>
          )}

          {delivery ? (
            <div className="mt-4 space-y-1.5">
              <Label htmlFor="co-address">כתובת בירוחם<Star show={bad("address")} /></Label>
              <Input id="co-address" aria-invalid={bad("address")} className={bad("address") ? BAD : undefined} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="רחוב, מספר בית, קומה" autoComplete="street-address" />
              <p className="text-sm text-muted-foreground">המשלוח מגיע ביום שישי, בתחומי ירוחם.</p>
            </div>
          ) : onlyPoint ? (
            <p className="mt-3 flex items-start gap-2 text-sm text-muted-foreground">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary/70" aria-hidden="true" />
              <span>
                <span className="text-foreground">{onlyPoint.name}</span>
                {onlyPoint.location && `, ${formatAddress(onlyPoint.location)}`}
                {settings.pickup_hours && (
                  <span className="block">
                    יום שישי, <bdi>{settings.pickup_hours}</bdi>
                  </span>
                )}
                {stallShort[onlyPoint.id] && <span className="block text-destructive">&quot;{stallShort[onlyPoint.id]}&quot; אזל בדוכן הזה</span>}
              </span>
            </p>
          ) : pickupPoints.length > 1 ? (
            <div className="mt-4">
              <p id="co-stall" className="mb-2 text-sm font-medium">
                מאיזה דוכן לאסוף?
                <Star show={bad("stall")} />
              </p>
              <div className="grid gap-2" role="radiogroup" aria-labelledby="co-stall">
                {pickupPoints.map((p) => (
                  <Choice
                    key={p.id}
                    on={pickupStallId === p.id}
                    disabled={Boolean(stallShort[p.id])}
                    onClick={() => setPickupStallId(p.id)}
                    icon={MapPin}
                    title={p.name}
                    sub={stallShort[p.id] ? `"${stallShort[p.id]}" אזל בדוכן הזה` : formatAddress(p.location)}
                  />
                ))}
              </div>
              {settings.pickup_hours && (
                <p className="mt-2 text-sm text-muted-foreground">
                  יום שישי, <bdi>{settings.pickup_hours}</bdi>
                </p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              {formatAddress(settings.pickup_address)}. יום שישי, <bdi>{settings.pickup_hours}</bdi>
            </p>
          )}
        </section>

        <section>
          <div className="flex items-baseline justify-between">
            <h3 className={GROUP}>הפרטים שלכם</h3>
            {onLogin && (
              <button type="button" onClick={onLogin} className="-my-2 min-h-11 text-sm text-primary underline underline-offset-2">
                יש לי חשבון
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="co-name">שם מלא<Star show={bad("name")} /></Label>
              <Input id="co-name" aria-invalid={bad("name")} className={bad("name") ? BAD : undefined} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-phone">טלפון<Star show={bad("phone")} /></Label>
              <Input id="co-phone" aria-invalid={bad("phone")} className={bad("phone") ? BAD : undefined} type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="050-0000000" autoComplete="tel" />
              {triedSend && phoneIssue && phoneIssue !== "empty" && <p className="text-sm text-destructive">{PHONE_PROBLEM_TEXT[phoneIssue]}</p>}
            </div>
          </div>

          {withGreeting || greetingNote ? (
            <div className="mt-3 space-y-1.5">
              <Label htmlFor="co-greeting">ברכה לכרטיס</Label>
              <Textarea id="co-greeting" autoFocus={withGreeting && !greetingNote} value={greetingNote} onChange={(e) => setGreetingNote(e.target.value)} placeholder="מה לכתוב בכרטיס שמצורף לזר" maxLength={1000} rows={2} />
            </div>
          ) : null}
          {withNotes || notes ? (
            <div className="mt-3 space-y-1.5">
              <Label htmlFor="co-notes">הערה אלינו</Label>
              <Textarea id="co-notes" autoFocus={withNotes && !notes} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="העדפת צבע, הוראות למשלוח" rows={2} />
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-x-5">
            {!withGreeting && !greetingNote && (
              <button type="button" onClick={() => setWithGreeting(true)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary">
                <Gift className="h-4 w-4" aria-hidden="true" />
                להוסיף ברכה
              </button>
            )}
            {!withNotes && !notes && (
              <button type="button" onClick={() => setWithNotes(true)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary">
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                להוסיף הערה
              </button>
            )}
          </div>
        </section>

        <section>
          <h3 id="co-pay" className={GROUP}>
            תשלום
            <Star show={bad("pay")} />
          </h3>
          <div className={`grid gap-2.5 ${delivery ? "" : "grid-cols-2"}`} role="radiogroup" aria-labelledby="co-pay">
            <Choice on={paymentMethod === "bit"} onClick={() => setPaymentMethod("bit")} title="ביט" sub="אחרי השליחה" />
            {/* Cash is paid at the stall; the courier never collects money. */}
            {!delivery && <Choice on={paymentMethod === "cash"} onClick={() => setPaymentMethod("cash")} title="מזומן" sub="באיסוף" />}
          </div>
        </section>

        <section className="border-t border-primary/10 pt-4 text-sm">
          <ul className="space-y-1.5">
            {cartItems.map((it) => (
              <li key={it.productId} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">
                  {it.title}
                  {it.qty > 1 && <span className="text-muted-foreground"> ×{it.qty}</span>}
                </span>
                <span className="tabular-nums">{formatILS(it.price * it.qty)}</span>
              </li>
            ))}
            {delivery && (
              <li className="flex justify-between">
                <span>משלוח</span>
                <span className="tabular-nums">{formatILS(deliveryPrice)}</span>
              </li>
            )}
          </ul>
          <div className="flex items-center justify-between">
            <button type="button" onClick={onBackToCart} disabled={submitting} className="min-h-11 text-primary underline underline-offset-2">
              לשנות את העגלה
            </button>
            {discountPercent > 0 && <span className="text-primary">כולל {discountPercent}% הנחת לקוח קבוע</span>}
          </div>
          <PrivacyNotice use="order" part="privacy" className="mt-2 text-start" />
        </section>
      </div>

      <div className="border-t border-primary/10 bg-card px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        {submitError && (
          <p role="alert" className="mb-2 rounded-md bg-destructive/10 p-2 text-center text-sm text-destructive">
            {submitError}
          </p>
        )}
        {/* Only for what no field can fix (closed, sold out at the stall). */}
        {triedSend && missing.length > 0 && !Object.values(empty).some(Boolean) && (
          <p role="alert" className="mb-2 text-center text-sm text-destructive">
            {missing.join(", ")}
          </p>
        )}
        <Button className="w-full rounded-full text-base" size="lg" disabled={submitting} onClick={send}>
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              שולח…
            </>
          ) : (
            <>
              שליחת ההזמנה · <bdi className="tabular-nums">{formatILS(total)}</bdi>
            </>
          )}
        </Button>
        <PrivacyNotice use="order" part="terms" className="mt-2" />
      </div>
    </DialogContent>
  );
}
