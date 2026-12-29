"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Minus, Plus, ShoppingBag, Store, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ImageCarousel } from "@/components/ImageCarousel";
import { formatILS } from "@/lib/utils";
import { applyDiscount } from "@/lib/pricing";
import { type Product } from "@/types";
import { useCycleTime } from "@/lib/cycleTime";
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

  const { isPreorderPhase: inPreorder } = useCycleTime();
  const { mode } = useStoreMode();
  const isRealtimeMode = mode === "realtime";
  // With a week state a sold-out bouquet goes to next Friday, when that can be ordered.
  const isSoldOut = state ? state.soldOut && !state.movesToNextFriday : isRealtimeMode && (stock <= 0 || product.is_available === false);
  // Two different notices: sold out (no bouquets left) / can't order right now.
  const isOutOfStock = isSoldOut || orderingClosed;
  // In the cart for this Friday: no more than what is left.
  const atMax = !!state && !state.soldOut && state.max !== null && qty >= state.max;
  const add = () => (onAdd ? onAdd(!!state?.movesToNextFriday) : onChange(qty + 1));
  const blockedLabel = orderingClosed ? "לא ניתן להזמין כרגע" : state?.soldOut ? state.note : "אזל מהמלאי";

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
        // Wide on a phone, so the price shows without scrolling; the whole square picture where there is room.
        className="sm:aspect-square"
        imageClassName="transition-transform duration-500 ease-out group-hover:scale-105"
      >
        {/* Sold out this week: a small soft tag, the card stays as it is. */}
        {state?.soldOut && !isOutOfStock && (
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

      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div className="space-y-1">
          <h3 className="brand-serif text-xl font-bold leading-tight text-primary">
            {product.title}
          </h3>
          {product.description ? (
            <>
              <p
                ref={descRef}
                className={
                  expanded
                    ? "text-sm text-muted-foreground"
                    : "line-clamp-4 text-sm text-muted-foreground"
                }
              >
                {product.description}
              </p>
              {isClamped ? (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  aria-expanded={expanded}
                  className="-mb-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:text-primary/80"
                >
                  {expanded ? (
                    <>
                      <ChevronUp className="h-3 w-3" />
                      פחות
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3 w-3" />
                      עוד על הזר
                    </>
                  )}
                </button>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div>
            {showMemberPrice && (
              <p className="text-xs font-medium text-gold-foreground">
                מחיר לקוח קבוע, {discountPercent}% הנחה
              </p>
            )}
            <p className="flex items-baseline gap-2">
              <span className="brand-serif text-3xl font-bold leading-none text-primary tabular-nums">
                {formatILS(showMemberPrice ? discountedPrice : product.price_standard)}
              </span>
              {showMemberPrice && (
                <s className="text-sm text-muted-foreground tabular-nums">
                  <span className="sr-only">במקום </span>
                  {formatILS(product.price_standard)}
                </s>
              )}
            </p>
          </div>
          {state && !isOutOfStock && (
            <p className={state.soldOut ? "text-sm text-muted-foreground" : "text-sm font-medium text-primary"}>
              {state.left !== null ? `נשארו ${state.left}` : state.movesToNextFriday ? "אפשר להזמין לשישי הבא" : state.note}
            </p>
          )}
        </div>

        {state && !orderingClosed && availableNow && !state.soldOut && (
          <p className="text-xs text-muted-foreground">
            {availableNow.length > 0 ? `זמין עכשיו: ${availableNow.join(" · ")}` : "אזל בדוכנים"}
          </p>
        )}

        <div className="pt-1">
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
            <div className="flex items-center justify-between rounded-full border border-primary/20 bg-primary/5">
              <Button
                variant="ghost"
                size="icon"
                className="rounded-full"
                onClick={() => onChange(qty + 1)}
                aria-label={`הוספת עוד ${product.title}`}
                disabled={isOutOfStock || atMax}
              >
                <Plus className="h-4 w-4" />
              </Button>
              <span aria-live="polite" className="min-w-6 text-center font-bold tabular-nums text-primary">
                {qty}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="rounded-full"
                onClick={() => onChange(qty - 1)}
                aria-label={`הפחתת ${product.title}`}
              >
                <Minus className="h-4 w-4" />
              </Button>
            </div>
          )}
          {state?.soldOut && onRequest && (
            <button
              type="button"
              onClick={onRequest}
              className="mt-1 min-h-11 w-full text-center text-sm font-medium text-primary underline-offset-2 hover:underline"
            >
              {requestLabel}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
