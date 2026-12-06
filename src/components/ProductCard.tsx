"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Minus, Plus, ShoppingBag, Store, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ImageCarousel } from "@/components/ImageCarousel";
import { formatILS } from "@/lib/utils";
import { applyDiscount } from "@/lib/pricing";
import { type Product } from "@/types";
import { useCycleTime } from "@/lib/cycleTime";
import { useSystemSettings } from "@/lib/useSystemSettings";
import { useStoreMode } from "@/context/StoreModeContext";
import type { CardState } from "@/lib/site-week";

type Props = {
  product: Product;
  qty: number;
  onChange: (qty: number) => void;
  qualifiesForMember: boolean;
  /** Discount percent the customer actually gets (server-computed). */
  discountPercent?: number;
  stock?: number;
  /** Eagerly preload the cover image (above-the-fold cards only). */
  priority?: boolean;
  /** Nothing can be ordered right now: "can't order now", not "sold out". */
  orderingClosed?: boolean;
  /** What the card says this part of the week (docs/stock-plan.md §5.1). Without it: the old behaviour. */
  state?: CardState;
  /** Add one (moves the cart to next Friday when the bouquet is sold out this week). */
  onAdd?: (movesToNextFriday: boolean) => void;
  /** Waitlist / "לבקש בכל זאת" for a sold-out bouquet. */
  onRequest?: () => void;
  requestLabel?: string;
  /** Friday: the stalls (and "משלוח") that still have it. */
  availableNow?: string[];
};

export function ProductCard({
  product,
  qty,
  onChange,
  qualifiesForMember,
  discountPercent: customerDiscountPercent = 0,
  stock = 0,
  priority = false,
  orderingClosed = false,
  state,
  onAdd,
  onRequest,
  requestLabel = "רשימת המתנה",
  availableNow,
}: Props) {
  // Same rule the server uses in /api/orders (never the stored price_member).
  const discountedPrice = applyDiscount(
    product.price_standard,
    customerDiscountPercent,
  );
  const showMemberPrice =
    qualifiesForMember && discountedPrice < product.price_standard;
  const discountPercent = showMemberPrice ? customerDiscountPercent : 0;

  const settings = useSystemSettings();
  const { isPreorderPhase: inPreorder } = useCycleTime();
  const { mode } = useStoreMode();
  const isRealtimeMode = mode === "realtime";
  // With a week state a sold-out bouquet is never blocked: it goes to next Friday.
  const isSoldOut = state ? false : isRealtimeMode && (stock <= 0 || product.is_available === false);
  // Two different notices: sold out (no bouquets left) / can't order right now.
  const isOutOfStock = isSoldOut || orderingClosed;
  // In the cart for this Friday: no more than what is left.
  const atMax = !!state && !state.soldOut && state.max !== null && qty >= state.max;
  const add = () => (onAdd ? onAdd(!!state?.movesToNextFriday) : onChange(qty + 1));
  const blockedLabel = orderingClosed ? "לא ניתן להזמין כרגע" : "אזל מהמלאי";

  const [expanded, setExpanded] = useState(false);
  const descRef = useRef<HTMLParagraphElement>(null);
  const [isClamped, setIsClamped] = useState(false);
  const images = product.image_urls?.length
    ? product.image_urls
    : product.image_url
      ? [product.image_url]
      : [];

  useEffect(() => {
    const el = descRef.current;
    if (!el) {
      setIsClamped(false);
      return;
    }
    setIsClamped(el.scrollHeight > el.clientHeight);
  }, [product.description]);

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-primary/10 bg-card shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
      <ImageCarousel
        images={images}
        alt={product.title}
        resetKey={product.id}
        priority={priority}
        imageClassName="transition-transform duration-500 ease-out group-hover:scale-105"
      >
        {/* Sold out this week: a small soft tag, the card stays as it is. */}
        {state?.soldOut && !orderingClosed && (
          <span className="absolute right-3 top-3 z-20 rounded-full bg-background/90 px-3 py-1 text-xs font-medium text-foreground shadow-sm">
            {state.note}
          </span>
        )}
        {/* Out of Stock Overlay */}
        {isOutOfStock && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 backdrop-blur-sm rounded-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-background/95 px-4 py-2 text-center shadow-lg">
              <X className="h-5 w-5 text-destructive" aria-hidden="true" />
              <span className="text-sm font-semibold text-foreground">{blockedLabel}</span>
            </div>
          </div>
        )}
      </ImageCarousel>

      <p className="px-5 pt-2 text-[11px] leading-snug text-muted-foreground">
        התמונות להמחשה בלבד
      </p>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="space-y-1">
          <h3 className="brand-serif text-lg font-bold leading-tight text-primary">
            {product.title}
          </h3>
          {product.description ? (
            <>
              <p
                ref={descRef}
                className={
                  expanded
                    ? "text-sm text-muted-foreground"
                    : "line-clamp-2 text-sm text-muted-foreground"
                }
              >
                {product.description}
              </p>
              {isClamped ? (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  aria-expanded={expanded}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80"
                >
                  {expanded ? (
                    <>
                      <ChevronUp className="h-3 w-3" />
                      הסתר תיאור
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3 w-3" />
                      הרחב תיאור
                    </>
                  )}
                </button>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="mt-1 space-y-1.5 rounded-lg border border-primary/10 bg-cream/60 p-3">
          {showMemberPrice ? (
            <>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">מחיר רגיל</span>
                <span className="text-base text-muted-foreground line-through tabular-nums">
                  {formatILS(product.price_standard)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-primary">
                  מחיר לקוח קבוע
                </span>
                <span className="brand-serif text-2xl font-bold text-primary tabular-nums">
                  {formatILS(discountedPrice)}
                </span>
              </div>
              {discountPercent > 0 && (
                <p className="text-[11px] text-gold-foreground">
                  חיסכון של {discountPercent}% במחיר לקוח קבוע
                </p>
              )}
            </>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">מחיר</span>
              <span className="brand-serif text-2xl font-bold text-primary tabular-nums">
                {formatILS(product.price_standard)}
              </span>
            </div>
          )}
        </div>

        {state && !orderingClosed && (
          <div className="space-y-0.5 text-sm">
            <p className={state.soldOut ? "text-muted-foreground" : "font-medium text-primary"}>
              {state.left !== null ? `נשארו ${state.left}` : state.soldOut ? "אפשר להזמין לשישי הבא" : state.note}
            </p>
            {availableNow && !state.soldOut && (
              <p className="text-xs text-muted-foreground">
                {availableNow.length > 0 ? `זמין עכשיו: ${availableNow.join(" · ")}` : "אזל בדוכנים"}
              </p>
            )}
          </div>
        )}

        {showMemberPrice ? (
          <p className="text-[11px] leading-snug text-gold-foreground">
            *הנחת לקוח קבוע של {discountPercent}% מוענקת לכם באופן
            אוטומטי — {discountPercent}% הנחה על כל הזמנה
          </p>
        ) : (
          <p className="text-[11px] leading-snug text-muted-foreground">
            *הנחת לקוח קבוע של {settings.member_discount_percent}% זמינה למשתמשים רשומים
            שביצעו {settings.club_discount_threshold} הזמנות או יותר באתר
          </p>
        )}

        <div className="mt-auto pt-1">
          {qty === 0 ? (
            <Button
              variant={isOutOfStock ? "outline" : "default"}
              className="w-full rounded-full shadow-sm"
              onClick={() => !isOutOfStock && add()}
              disabled={isOutOfStock}
            >
              <ShoppingBag className="h-4 w-4" />
              {isOutOfStock
                ? blockedLabel
                : state
                ? state.button
                : isRealtimeMode
                ? "הוסף לסל"
                : inPreorder
                ? "הזמנה מראש"
                : "הוסף לסל"}
            </Button>
          ) : (
            <div className="flex items-center justify-between rounded-full border border-primary/20 bg-primary/5 px-2 py-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full"
                onClick={() => onChange(qty + 1)}
                aria-label="הוסף עוד אחד"
                disabled={isOutOfStock || atMax}
              >
                <Plus className="h-4 w-4" />
              </Button>
              <span className="min-w-6 text-center font-bold tabular-nums text-primary">
                {qty}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full"
                onClick={() => onChange(qty - 1)}
                aria-label="הסר אחד"
              >
                <Minus className="h-4 w-4" />
              </Button>
            </div>
          )}
          {state?.soldOut && onRequest && (
            <button
              type="button"
              onClick={onRequest}
              className="mt-2 w-full text-center text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              {requestLabel}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
