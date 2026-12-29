"use client";

// The cart: the bouquets, one total and one button. How to get the order is
// chosen at the next step, so here it is only one short line.

import { Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MemberLine } from "@/components/shop/MemberOffer";
import { formatILS } from "@/lib/utils";
import { useSystemSettings } from "@/lib/useSystemSettings";
import type { CartItem, DeliveryType } from "@/types";

export type CartDrawerProps = {
  cartItems: CartItem[];
  subtotal: number;
  /** Including the delivery fee, when delivery is already chosen. */
  total: number;
  deliveryType: DeliveryType;
  onQtyChange: (id: string, qty: number) => void;
  /** How many of a bouquet can be ordered. */
  maxOf: (id: string) => number;
  onCheckout: () => void;
  onContinue: () => void;
  /** The Fridays one can order for (empty = only the usual one). */
  fridays: string[];
  cartFriday: string | null;
  fridayName: (f: string) => string;
  onPickFriday: (f: string) => void;
  /** Bouquets in the cart that are sold out for the chosen Friday. */
  shortTitles: string[];
  nextFriday: string | null;
  guest: boolean;
  discountPercent: number;
  completed: number;
};

export function CartDrawer({
  cartItems,
  subtotal,
  total,
  deliveryType,
  onQtyChange,
  maxOf,
  onCheckout,
  onContinue,
  fridays,
  cartFriday,
  fridayName,
  onPickFriday,
  shortTitles,
  nextFriday: next,
  guest,
  discountPercent,
  completed,
}: CartDrawerProps) {
  const settings = useSystemSettings();
  const deliveryPrice = Number(settings.delivery_fee ?? 0) || 0;
  const withDelivery = deliveryType === "delivery" && total > subtotal;

  if (cartItems.length === 0) {
    return (
      <DialogContent className="flex max-w-md flex-col gap-0 p-0">
        <DialogHeader>
          <DialogTitle>העגלה שלי</DialogTitle>
        </DialogHeader>
        <div className="flex flex-1 flex-col items-center px-4 py-14 text-center">
          <ShoppingBag className="mb-3 h-10 w-10 text-primary/40" aria-hidden="true" />
          <p className="font-medium">העגלה ריקה</p>
          <p className="mt-1 text-sm text-muted-foreground">בחרו זר, והוא יחכה לכם כאן.</p>
          <Button className="mt-5 rounded-full px-8" onClick={onContinue}>
            לזרים
          </Button>
        </div>
      </DialogContent>
    );
  }

  return (
    <DialogContent className="flex max-w-md flex-col gap-0 p-0">
      <DialogHeader>
        <DialogTitle>העגלה שלי</DialogTitle>
      </DialogHeader>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {cartFriday &&
          (fridays.length > 1 ? (
            <div className="mb-3 flex flex-wrap gap-2" role="radiogroup" aria-label="לאיזה שישי">
              {fridays.map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={f === cartFriday}
                  onClick={() => onPickFriday(f)}
                  className={`min-h-11 rounded-full border px-4 text-sm font-medium transition ${
                    f === cartFriday ? "border-primary bg-primary text-primary-foreground" : "border-primary/20 bg-card hover:bg-accent"
                  }`}
                >
                  {fridayName(f)}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">ל{fridayName(cartFriday)}</p>
          ))}

        {shortTitles.length > 0 && (
          <p role="alert" className="mt-2 rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-warning-ink">
            {shortTitles.join(", ")}: אין מספיק לשישי הזה. אפשר להוריד כמות או להסיר.
            {next && (
              <button type="button" className="ms-1 min-h-11 font-semibold underline" onClick={() => onPickFriday(next)}>
                להעביר לשישי הבא
              </button>
            )}
          </p>
        )}

        <ul className="divide-y divide-primary/10">
          {cartItems.map((it) => (
            <li key={it.productId} className="flex items-center gap-4 py-4">
              {it.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.image_url} alt="" className="h-24 w-20 shrink-0 rounded-xl object-cover" />
              ) : (
                <span className="flex h-24 w-20 shrink-0 items-center justify-center rounded-xl bg-primary/5 text-primary/30">
                  <ShoppingBag className="h-6 w-6" aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium leading-snug">{it.title}</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex items-center rounded-full border border-primary/20" role="group" aria-label={`כמה ${it.title}`}>
                    <button
                      type="button"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-accent disabled:opacity-30"
                      onClick={() => onQtyChange(it.productId, it.qty + 1)}
                      disabled={it.qty >= maxOf(it.productId)}
                      aria-label={`עוד ${it.title}`}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span aria-live="polite" className="min-w-6 text-center font-medium tabular-nums">
                      {it.qty}
                    </span>
                    <button
                      type="button"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-accent"
                      onClick={() => onQtyChange(it.productId, it.qty - 1)}
                      aria-label={it.qty === 1 ? `הסרת ${it.title} מהעגלה` : `פחות ${it.title}`}
                    >
                      {it.qty === 1 ? <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> : <Minus className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>
                  <span className="font-semibold tabular-nums">{formatILS(it.price * it.qty)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-primary/10 bg-card px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <div className="flex items-baseline justify-between">
          <span className="font-medium">סך הכול</span>
          <span className="brand-serif text-2xl font-bold tabular-nums text-primary">{formatILS(total)}</span>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {withDelivery ? `כולל משלוח ב-${formatILS(deliveryPrice)}` : `איסוף חינם, או משלוח עד הבית ב-${formatILS(deliveryPrice)}`}
        </p>
        <Button size="lg" className="mt-4 w-full rounded-full text-base" onClick={onCheckout} disabled={shortTitles.length > 0}>
          להמשך ההזמנה
        </Button>
        <div className="mt-3 text-center">
          <MemberLine guest={guest} discountPercent={discountPercent} completed={completed} />
        </div>
      </div>
    </DialogContent>
  );
}
