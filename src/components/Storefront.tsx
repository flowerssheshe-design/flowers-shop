"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Store as StoreIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProductGrid } from "@/components/ProductGrid";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { OrderConfirmation } from "@/components/OrderConfirmation";
import { LoginDialog } from "@/components/LoginDialog";
import { CartDrawer } from "@/components/shop/CartDrawer";
import { CheckoutDialog, type PickupPoint } from "@/components/shop/CheckoutDialog";
import { MemberDialog, MemberHeadline, useMemberOffer } from "@/components/shop/MemberOffer";
import { formatILS } from "@/lib/utils";
import { applyDiscount } from "@/lib/pricing";
import {
  type CartItem,
  type DeliveryType,
  type Order,
  type Product,
  type SessionUser,
} from "@/types";
import { useSystemSettings } from "@/lib/useSystemSettings";
import { laterFridays, nextFriday, shortDate, stockLimited, type SiteWeek } from "@/lib/site-week";
import { phoneProblem } from "@/lib/customer-phone";
import { StockRequestDialog } from "@/components/StockRequestDialog";
import { useStoreMode } from "@/context/StoreModeContext";
import { createClient } from "@/lib/supabase/client";
import {
  saveOrderState,
  restoreOrderState,
  clearOrderState,
} from "@/lib/orderState";

type Props = {
  products: Product[];
  user: SessionUser | null;
  qualifiesForMember: boolean;
  /** Discount percent the customer actually gets (server-computed). */
  discountPercent?: number;
  completedOrderCount: number;
  /** /api/inventory's answer, sent with the page (the cards show the right part of the week at once). */
  initialStock?: unknown;
};

type StockView = {
  stockById: Record<string, number>;
  available: Record<string, boolean>;
  pickupPoints: PickupPoint[];
  pickupClosed: boolean;
  orderingClosed: boolean;
  deliveryStock: Record<string, number> | null;
  site: SiteWeek | null;
};

/** Reads /api/inventory's answer. */
function readStock(raw: unknown): StockView | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, any>;
  if (!Array.isArray(data.inventory)) return null;
  const stockById: Record<string, number> = {};
  const available: Record<string, boolean> = {};
  for (const item of data.inventory) {
    // "orderable" = what can still be ordered at some pickup point or for delivery.
    const stock = item.orderable ?? item.live_stock_count ?? 0;
    stockById[item.product_id] = stock;
    available[item.product_id] = stock > 0;
  }
  return {
    stockById,
    available,
    pickupPoints: Array.isArray(data.pickup_points) ? data.pickup_points : [],
    pickupClosed: data.pickup_closed === true,
    orderingClosed: data.ordering_closed === true,
    deliveryStock: data.delivery_stock ?? null,
    site: data.site && Array.isArray(data.site.fridays) ? (data.site as SiteWeek) : null,
  };
}

export function Storefront({
  products,
  user,
  qualifiesForMember,
  discountPercent = 0,
  completedOrderCount,
  initialStock,
}: Props) {
  // Sent with the page: used for the first render, then refreshed by polling.
  const [first] = useState(() => readStock(initialStock));
  const searchParams = useSearchParams();
  const { mode, isLoading: storeModeLoading, isStallOpen } = useStoreMode();
  const settings = useSystemSettings();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginMode, setLoginMode] = useState<"login" | "register">("login");
  const router = useRouter();
  const [submittedOrder, setSubmittedOrder] = useState<Order | null>(null);
  const [submittedLink, setSubmittedLink] = useState<string | null>(null);
  const [submittedPickup, setSubmittedPickup] = useState<PickupPoint | null>(null);
  const [stockById, setStockById] = useState<Record<string, number>>(first?.stockById ?? {});
  const [pickupPoints, setPickupPoints] = useState<PickupPoint[]>(first?.pickupPoints ?? []);
  // Friday: the pickup stalls (or all of them) opened and closed again.
  const [stallsPickupClosed, setStallsPickupClosed] = useState(first?.pickupClosed ?? false);
  const [stallsDone, setStallsDone] = useState(first?.orderingClosed ?? false);
  const [deliveryStock, setDeliveryStock] = useState<Record<string, number> | null>(first?.deliveryStock ?? null);
  const [pickupStallId, setPickupStallId] = useState<string>("");
  // Friday: every pickup stall is closed / every stall is closed (nowhere to bring orders from).
  const [stockLoading, setStockLoading] = useState(!first);
  const [liveProducts, setLiveProducts] = useState<Product[]>(() =>
    first ? products.map((p) => (first.available[p.id] !== undefined ? { ...p, is_available: first.available[p.id] } : p)) : products,
  );
  // The part of the week and the Fridays one can order for (null before it loads).
  const [site, setSite] = useState<SiteWeek | null>(first?.site ?? null);
  // The Friday the customer picked for the cart (null = the first one open).
  const [cartFridayPick, setCartFridayPick] = useState<string | null>(null);
  // A sold-out bouquet added while the cart is for this Friday: ask to move the cart.
  const [moveAsk, setMoveAsk] = useState<string | null>(null);
  // "רשימת המתנה" / "לבקש בכל זאת" for this bouquet.
  const [requestFor, setRequestFor] = useState<Product | null>(null);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [name, setName] = useState(user?.fullName ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [address, setAddress] = useState(user?.address ?? "");
  const [notes, setNotes] = useState("");
  const [deliveryType, setDeliveryType] = useState<DeliveryType>("pickup");
  const [submitting, setSubmitting] = useState(false);
  // The regulars' invitation: once, between pressing "send" and the order going out.
  const memberOffer = useMemberOffer();
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerSeen, setOfferSeen] = useState(false);
  const [sendAfterJoin, setSendAfterJoin] = useState(false);
  const [joined, setJoined] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"bit" | "paybox" | "cash" | "">("");
  const [greetingNote, setGreetingNote] = useState("");

  // Fetch inventory for stock display in Live Sale mode
  useEffect(() => {
    async function fetchStock() {
      try {
        const res = await fetch("/api/inventory", { cache: "no-store" });
        const v = res.ok ? readStock(await res.json()) : null;
        if (v) {
           const availability = v.available;
           setPickupPoints(v.pickupPoints);
           setStallsPickupClosed(v.pickupClosed);
           setStallsDone(v.orderingClosed);
           setDeliveryStock(v.deliveryStock);
           setSite(v.site);
           setStockById(v.stockById);
           // Reflect live inventory into product availability so that when
           // an admin cancels/deletes an order and stock is restored, the
           // product becomes purchasable again immediately.
           setLiveProducts((prev) =>
             prev.map((p) =>
               availability[p.id] !== undefined
                 ? { ...p, is_available: availability[p.id] }
                 : p,
             ),
           );
        }
      } catch (e) {
        console.error("Failed to fetch stock:", e);
      } finally {
        setStockLoading(false);
      }
    }
    // The page was made in advance: get the newest numbers right away.
    fetchStock();

    // Realtime subscription + polling fallback for instant and reliable stock updates
    let supabase: ReturnType<typeof createClient> | null = null;
    let channel: ReturnType<
      ReturnType<typeof createClient>["channel"]
    > | null = null;

    // Polling fallback: always refresh stock every 5 seconds (even before
    // mode loads or if Supabase realtime is unavailable)
    const pollInterval = setInterval(fetchStock, 5000);

    if (mode === "realtime") {
      supabase = createClient();
      channel = supabase
        .channel("inventory-changes")
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "inventory",
          },
          // The per-stall numbers are worked out on the server: just reload them.
          () => {
            fetchStock();
          }
        )
        .subscribe();
    }

    return () => {
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
      clearInterval(pollInterval);
    };
  }, [mode, first]);

  // Keep form in sync when user logs in/out
  useEffect(() => {
    if (user) {
      setName((v) => (v ? v : user.fullName ?? ""));
      setPhone((v) => (v ? v : user.phone ?? ""));
      setAddress((v) => (v ? v : user.address ?? ""));
    }
  }, [user]);

  // Sync liveProducts when the server-rendered products prop changes.
  // This handles cases like a full page reload after server-side updates.
  useEffect(() => {
    // What is sold out stays known.
    setLiveProducts((prev) => {
      const sold = new Map(prev.map((p) => [p.id, p.is_available]));
      return products.map((p) => ({ ...p, is_available: sold.get(p.id) ?? p.is_available }));
    });
  }, [products]);

  // If user navigates back to the storefront (e.g. via ?reset=1 or browser back),
  // clear the submitted-order lock so they can shop again.
  useEffect(() => {
    if (searchParams?.get("reset") === "1") {
      setSubmittedOrder(null);
      setQty({});
      setCheckoutOpen(false);
      setCartOpen(false);
      setNotes("");
      setGreetingNote("");
      try {
        const url = new window.URL(window.location.href);
        url.searchParams.delete("reset");
        window.history.replaceState({}, "", url.toString());
      } catch {
        // ignore
      }
    }
  }, [searchParams]);

  // Restore persisted order state after successful auth redirect.
  useEffect(() => {
    if (searchParams?.get("restoreOrder") !== "1") return;
    const saved = restoreOrderState();
    if (!saved) return;
    setQty(saved.qty);
    setCartFridayPick(saved.friday ?? null);
    setName(saved.checkout.name);
    setPhone(saved.checkout.phone);
    setAddress(saved.checkout.address);
    setNotes(saved.checkout.notes);
    setGreetingNote(saved.checkout.greetingNote ?? "");
    setDeliveryType(saved.checkout.deliveryType);
    setPaymentMethod(saved.checkout.paymentMethod);
    if (saved.resume) setCheckoutOpen(true);
    clearOrderState();
    try {
      const url = new window.URL(window.location.href);
      url.searchParams.delete("restoreOrder");
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore
    }
  }, [searchParams]);

  // Cart items priced exactly like the server prices them (see /api/orders).
  const cartItems: CartItem[] = useMemo(() => {
    return products
      .filter((p) => (qty[p.id] ?? 0) > 0)
      .map((p) => {
        const price = applyDiscount(p.price_standard, discountPercent);
        return {
          productId: p.id,
          title: p.title,
          qty: qty[p.id],
          price,
          image_url: p.image_url,
        };
      });
  }, [products, qty, discountPercent]);

  const subtotal = cartItems.reduce((s, it) => s + it.price * it.qty, 0);
  const deliveryFee =
    deliveryType === "delivery" ? Number(settings.delivery_fee ?? 0) || 0 : 0;
  const total = subtotal + deliveryFee;
  const cartCount = cartItems.reduce((s, it) => s + it.qty, 0);

  const onQtyChange = (id: string, q: number) => {
    setQty((prev) => {
      const next = { ...prev };
      if (q <= 0) delete next[id];
      else next[id] = q;
      return next;
    });
  };

  // The Friday the cart is for, and whether stock counts for it (only this
  // week's Friday once the supplier order was sent; later Fridays have no limit).
  const cartFriday = site ? (cartFridayPick && site.fridays.includes(cartFridayPick) ? cartFridayPick : site.fridays[0] ?? null) : null;
  const laterFriday = !!site && !!cartFriday && cartFriday !== site.thisFriday;
  const limited = site ? !!cartFriday && stockLimited(site, cartFriday) : mode === "realtime";
  const fridayName = (f: string) =>
    site && f === site.thisFriday ? (site.phase === "friday" ? "היום" : `שישי הקרוב (${shortDate(f)})`) : `שישי ${shortDate(f)}`;
  // Bouquets in the cart that are sold out for the cart's Friday.
  const cartShort = limited && !stockLoading ? cartItems.filter((it) => (stockById[it.productId] ?? 0) < it.qty).map((it) => it.title) : [];

  // Friday: where each bouquet can still be had right now ("זמין עכשיו").
  const availableNow = useMemo(() => {
    const out: Record<string, string[]> = {};
    if (site?.phase !== "friday") return out;
    for (const p of liveProducts) {
      const at = pickupPoints.filter((s) => (s.stock[p.id] ?? 0) > 0).map((s) => s.name);
      if ((deliveryStock?.[p.id] ?? 0) > 0) at.push("משלוח");
      out[p.id] = at;
    }
    return out;
  }, [site, liveProducts, pickupPoints, deliveryStock]);

  const later = !!site && laterFridays(site);

  function addToCart(id: string, movesToNextFriday: boolean) {
    if (movesToNextFriday && site) {
      if (cartItems.length === 0) {
        setCartFridayPick(nextFriday(site));
        onQtyChange(id, 1);
      } else {
        setMoveAsk(id);
      }
      return;
    }
    onQtyChange(id, (qty[id] ?? 0) + 1);
  }

  // Which pickup points can take the whole cart (in live sale; pre-orders have no limit).
  const stallShort = useMemo(() => {
    const out: Record<string, string | null> = {};
    for (const p of pickupPoints) {
      const short = limited ? cartItems.find((it) => (p.stock[it.productId] ?? 0) < it.qty) : undefined;
      out[p.id] = short ? short.title : null;
    }
    return out;
  }, [pickupPoints, cartItems, limited]);

  // Drop a chosen stall that is gone or can no longer take the cart.
  useEffect(() => {
    if (pickupStallId && (!pickupPoints.some((p) => p.id === pickupStallId) || stallShort[pickupStallId])) {
      setPickupStallId("");
    }
  }, [pickupPoints, pickupStallId, stallShort]);

  // The owner can turn off same-day pickup / delivery on Friday itself.
  const isFriday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", weekday: "short" }).format(new Date()) === "Fri";
  // An order for a later Friday is never closed by today's stalls.
  const pickupClosed = !laterFriday && (stallsDone || stallsPickupClosed || (isFriday && settings.friday_pickup === false));
  const deliveryClosed = !laterFriday && (stallsDone || (isFriday && settings.friday_delivery === false));
  // Nothing can be ordered right now (not the same as a bouquet that is sold out).
  const orderingClosed = pickupClosed && deliveryClosed;
  useEffect(() => {
    if (deliveryType === "pickup" && pickupClosed && !deliveryClosed) setDeliveryType("delivery");
    if (deliveryType === "delivery" && deliveryClosed && !pickupClosed) setDeliveryType("pickup");
  }, [deliveryType, pickupClosed, deliveryClosed]);

  // Cash is paid at the stall; the courier never collects money, so a delivery is paid in Bit.
  useEffect(() => {
    if (deliveryType === "delivery" && paymentMethod !== "bit") setPaymentMethod("bit");
  }, [deliveryType, paymentMethod]);

  const needsStall = deliveryType === "pickup" && pickupPoints.length > 0;

  // Only one stall can take this cart: choose it for the customer.
  useEffect(() => {
    if (!needsStall || pickupStallId) return;
    const usable = pickupPoints.filter((p) => !stallShort[p.id]);
    if (usable.length === 1) setPickupStallId(usable[0].id);
  }, [needsStall, pickupStallId, pickupPoints, stallShort]);

  // What is still missing before the order can be sent, in the customer's words.
  const missing: string[] = [];
  if (deliveryType === "pickup" ? pickupClosed : deliveryClosed) missing.push(deliveryType === "pickup" ? "איסוף עצמי סגור כרגע" : "משלוחים סגורים כרגע");
  if (cartItems.length === 0) missing.push("העגלה ריקה");
  if (needsStall && pickupStallId === "") missing.push("לבחור דוכן לאיסוף");
  if (name.trim().length < 2) missing.push("שם");
  if (phoneProblem(phone) !== null) missing.push("טלפון");
  if (deliveryType === "delivery" && address.trim().length < 4) missing.push("כתובת למשלוח");
  if (paymentMethod === "") missing.push("איך משלמים");

  const canSubmit = missing.length === 0;

   async function submitOrder() {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Validate stock availability before submitting in realtime mode
      if (limited && !stockLoading) {
        const insufficientItems = cartItems.filter((item) => {
          const have =
            deliveryType === "delivery"
              ? deliveryStock?.[item.productId] ?? stockById[item.productId] ?? 0
              : needsStall
                ? pickupPoints.find((p) => p.id === pickupStallId)?.stock[item.productId] ?? 0
                : stockById[item.productId] ?? 0;
          return have < item.qty;
        });
        if (insufficientItems.length > 0) {
          throw new Error(
            `המוצר "${insufficientItems[0].title}" אזל מהמלאי`,
          );
        }
      }
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: name.trim(),
          customer_phone: phone.trim(),
          delivery_address:
            deliveryType === "delivery" ? address.trim() : null,
          items: cartItems,
          total_amount: total,
          delivery_type: deliveryType,
          delivery_fee: deliveryFee,
          is_member: qualifiesForMember,
          notes: notes.trim() || null,
          fulfillment_type: deliveryType,
          payment_method: paymentMethod || undefined,
          greeting_note: greetingNote.trim() || null,
          pickup_stall_id: needsStall ? pickupStallId : null,
          for_friday: cartFriday ?? undefined,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const apiMsg = (errData as { error?: string }).error;
        throw new Error(apiMsg || "שגיאה בשליחת ההזמנה");
      }
      const data = (await res.json()) as { order: Order; link?: string | null };
      setSubmittedPickup(needsStall ? pickupPoints.find((p) => p.id === pickupStallId) ?? null : null);
      setSubmittedOrder(data.order);
      setSubmittedLink(data.link ?? null);
      // The order's own page: stays after a refresh and when coming back from Bit.
      if (data.link) router.push(`/order/${data.link}`);
      setCheckoutOpen(false);
      setCartOpen(false);
      setQty({});
      setCartFridayPick(null);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "שגיאה לא ידועה");
    } finally {
      setSubmitting(false);
    }
  }

  function sendOrOffer() {
    if (user || joined || offerSeen || !memberOffer) return submitOrder();
    setOfferSeen(true);
    setOfferOpen(true);
  }

  function openCheckout() {
    if (cartItems.length === 0) return;
    setSubmitError(null);
    setCheckoutOpen(true);
    setCartOpen(false);
  }

  if (submittedOrder) {
    return (
      <div className="min-h-screen bg-background">
        <SiteHeader cartCount={0} onCartClick={() => undefined} user={user} hasSubmittedOrder />
        <main id="main">
        <OrderConfirmation
          paymentMethod={submittedOrder.payment_method}
          order={submittedOrder}
          bitNumber={settings.bit_number}
          payboxNumber={settings.paybox_number}
          pickup={submittedPickup}
          joinToken={user || joined ? undefined : submittedLink ?? undefined}
        />
        </main>
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader
        cartCount={cartCount}
        onCartClick={() => setCartOpen(true)}
        user={user}
        hasSubmittedOrder={!!submittedOrder}
      />
      <main id="main">

      {/* Store / Products (short intro so the first bouquet shows right away) */}
      <section id="store" className="container scroll-mt-32 pb-10 pt-5 sm:pt-8">
        {/* In the page, not floating: it never covers a title or a button. */}
        {!storeModeLoading && (orderingClosed || isStallOpen) && (
          <p
            role="status"
            className={`mx-auto mb-4 flex w-fit items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium ${
              orderingClosed ? "border-border bg-muted text-foreground" : "border-success/30 bg-success-soft text-success"
            }`}
          >
            <StoreIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {orderingClosed
              ? stallsDone
                ? later ? "הדוכנים נסגרו להיום. אפשר להזמין לשישי הבא" : "הדוכנים נסגרו להיום. ההזמנות לשישי הבא ייפתחו בקרוב"
                : later ? "היום אין איסוף או משלוח מהאתר. אפשר להזמין לשישי הבא" : "היום אין איסוף או משלוח מהאתר"
              : "הדוכן פתוח! בואו לבקר"}
          </p>
        )}
        <div className="mb-5 text-center">
          <h1 className="brand-serif text-2xl font-bold leading-tight text-primary sm:text-3xl">
            זרים לכבוד שבת קודש
          </h1>
          {/* One line on a phone, so the parts are short; a narrower one breaks only between them. */}
          <p className="mt-1 text-[13px] text-muted-foreground sm:text-sm">
            {site?.phase === "closed" ? (
              later ? "הדוכנים נסגרו להיום. ששישי הבא לא יפתיע? אפשר כבר להזמין." : "תודה שקניתם אצלנו. שבת שלום!"
            ) : (
              <>
                <span className="whitespace-nowrap">
                  {site?.phase === "friday" ? "עכשיו בדוכנים" : site?.phase === "live" ? (
                    <>
                      לשישי <span className="hidden sm:inline">הקרוב </span>
                      {shortDate(site.thisFriday)}
                    </>
                  ) : (
                    "הזמנה מראש"
                  )}
                </span>{" "}
                <span className="whitespace-nowrap">· איסוף או משלוח</span>
              </>
            )}{" "}
            <MemberHeadline
              guest={!user}
              onJoin={() => {
                setLoginMode("register");
                setLoginOpen(true);
              }}
              discountPercent={discountPercent}
              completed={completedOrderCount}
            />
          </p>
        </div>
        <ProductGrid
          products={liveProducts}
          qtyById={qty}
          onQtyChange={onQtyChange}
          qualifiesForMember={qualifiesForMember}
          discountPercent={discountPercent}
          stockById={stockById}
          orderingClosed={site ? site.fridays.length === 0 : orderingClosed}
          site={site}
          cartFriday={cartFriday}
          onAdd={addToCart}
          onRequest={(p) => setRequestFor(p)}
          availableNow={availableNow}
        />
      </section>

      {/* About */}
      <section id="about" className="container scroll-mt-32 py-10">
        <div className="mx-auto max-w-3xl">
          <h2 className="brand-serif text-center text-2xl font-bold text-primary sm:text-3xl">
            אודות לתת מהלב
          </h2>
          <div className="divider-gold mx-auto mt-3 h-px w-24" />

<div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground sm:text-base">
  <p>
    היי, אנחנו <strong className="text-foreground">דרור ונוה</strong>.
  </p>
  <p>
    הכל התחיל ביום שישי אחד כשראינו כמה ההורים שלנו – משלמים על זר פרחים בסיסי לכבוד שבת. 
    הסתכלנו על המחירים המוגזמים בחוץ והבנו שחייב להיות פה שינוי.
  </p>
  <p>
    בשבילנו, פרחים ביום שישי זה לא סתם קישוט. פרחים זו הדרך הכי פשוטה להגיד תודה, להכניס אור לבית ולתת משהו קטן מכל הלב למי שאוהבים. 
    זה כלי מטורף לשמח אנשים ולחבר בין שכנים ומשפחה.
  </p>
  <p>
    החלטנו להרים את הכפפה ולפתוח את <strong className="text-foreground">&ldquo;לתת מהלב&rdquo;</strong> – משהו משלנו ולמען הקהילה:
  </p>
  
  <ul className="list-disc space-y-2 pr-5 text-foreground">
    <li>
      <strong>מחירים הוגנים:</strong> בלי גזירות ובלי מחירים מנופחים של יום שישי.
    </li>
    <li>
      <strong>איכות וטריות:</strong> זרים יפים, רעננים ומושקעים שבאמת מחזיקים.
    </li>
    <li>
      <strong>שיא הנוחות:</strong> מזמינים מראש באינטרנט, ואוספים בקלות או מקבלים במשלוח עד הבית.
    </li>
  </ul>

  <p>
    בלי סיבוכים ובלי פוזות – פשוט פרחים מעולים במחיר הגיוני, כדי שכל בית יוכל להרשות לעצמו לשמח ולתת מהלב לכבוד שבת.
  </p>
  
  <p className="font-semibold text-foreground pt-2">
    שתהיה שבת שלום! <br />
    דרור & נוה
  </p>
</div>

        </div>
      </section>

      </main>
      {/* Also the page's "צור קשר": phone, hours and pickup points. */}
      <SiteFooter className={cartCount > 0 ? "pb-24 md:pb-0" : undefined} pickupPoints={pickupPoints} />

      {/* Floating cart bar (mobile) */}
      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-primary/15 bg-background/95 p-3 backdrop-blur md:hidden">
          <Button
            className="w-full rounded-full"
            size="lg"
            onClick={() => setCartOpen(true)}
          >
            לעגלה ({cartCount}) · {formatILS(total)}
          </Button>
        </div>
      )}

      {/* Cart Drawer */}
      <Dialog open={cartOpen} onOpenChange={setCartOpen}>
        <CartDrawer
          cartItems={cartItems}
          subtotal={subtotal}
          total={total}
          deliveryType={deliveryType}
          onQtyChange={onQtyChange}
          maxOf={(id) => (limited && !stockLoading ? stockById[id] ?? 0 : 99)}
          onCheckout={openCheckout}
          onContinue={() => setCartOpen(false)}
          fridays={site?.fridays ?? []}
          cartFriday={cartFriday}
          fridayName={fridayName}
          onPickFriday={setCartFridayPick}
          shortTitles={cartShort}
          nextFriday={site && later ? nextFriday(site) : null}
          guest={!user}
          discountPercent={discountPercent}
          completed={completedOrderCount}
        />
      </Dialog>

      {/* A sold-out bouquet while the cart is for this Friday: one Friday per order. */}
      <Dialog open={moveAsk !== null} onOpenChange={(o) => !o && setMoveAsk(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>הזר הזה אזל לשישי הקרוב</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 p-4 text-sm">
            <p className="text-muted-foreground">
              כל הזמנה היא לשישי אחד. אפשר להעביר את כל הסל לשישי הבא{site ? ` (${shortDate(nextFriday(site))})` : ""} ולהוסיף אותו.
            </p>
            <Button
              className="w-full rounded-full"
              onClick={() => {
                if (site && moveAsk) {
                  setCartFridayPick(nextFriday(site));
                  onQtyChange(moveAsk, (qty[moveAsk] ?? 0) + 1);
                }
                setMoveAsk(null);
              }}
            >
              להעביר את הסל לשישי הבא
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => setMoveAsk(null)}>
              להשאיר את הסל לשישי הקרוב
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {site && (
        <StockRequestDialog
          product={requestFor}
          onClose={() => setRequestFor(null)}
          friday={site.thisFriday}
          kind={site.phase === "friday" ? "now" : "waitlist"}
          pickupPoints={pickupPoints}
          defaultName={name}
          defaultPhone={phone}
          onOrderNextFriday={
            later
              ? (p) => {
                  setRequestFor(null);
                  addToCart(p.id, true);
                }
              : undefined
          }
        />
      )}

      {/* Login or sign-up: from the strip, or "יש לי חשבון" in the order. */}
      <LoginDialog
        open={loginOpen}
        onOpenChange={(v) => {
          setLoginOpen(v);
          if (!v) setSendAfterJoin(false);
        }}
        initialMode={loginMode}
        reason={
          loginMode === "register" && !sendAfterJoin && memberOffer
            ? `${memberOffer.percent}% הנחה קבועה אחרי ${memberOffer.after} הזמנות עם חשבון.`
            : undefined
        }
        initialName={sendAfterJoin ? name : undefined}
        onSuccess={(mode) => {
          setLoginOpen(false);
          // A new account has no discount yet, so the price stands and the order goes out.
          // Logging in may lower it: the checkout comes back with the new total first.
          if (sendAfterJoin && mode === "register") {
            setJoined(true);
            void submitOrder();
            return;
          }
          saveOrderState({
            qty,
            friday: cartFridayPick,
            resume: checkoutOpen,
            checkout: {
              name,
              phone,
              address,
              notes,
              greetingNote,
              deliveryType,
              paymentMethod,
            },
          });
          window.location.href = "/?restoreOrder=1";
        }}
      />

      <MemberDialog
        open={offerOpen}
        onOpenChange={setOfferOpen}
        onChoose={(mode) => {
          setOfferOpen(false);
          setSendAfterJoin(true);
          setLoginMode(mode);
          setLoginOpen(true);
        }}
        onSkip={() => {
          setOfferOpen(false);
          void submitOrder();
        }}
      />

      {/* Checkout Modal */}
      <Dialog open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        <CheckoutDialog
          cartItems={cartItems}
          subtotal={subtotal}
          deliveryType={deliveryType}
          setDeliveryType={setDeliveryType}
          name={name}
          setName={setName}
          phone={phone}
          setPhone={setPhone}
          address={address}
          setAddress={setAddress}
          notes={notes}
          setNotes={setNotes}
          greetingNote={greetingNote}
          setGreetingNote={setGreetingNote}
          canSubmit={canSubmit}
          missing={missing}
          submitOrder={sendOrOffer}
          submitting={submitting}
          submitError={submitError}
          discountPercent={discountPercent}
          onLogin={
            user
              ? undefined
              : () => {
                  setLoginMode("login");
                  setLoginOpen(true);
                }
          }
          onBackToCart={() => {
            setCheckoutOpen(false);
            setCartOpen(true);
          }}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          pickupPoints={pickupPoints}
          pickupStallId={pickupStallId}
          setPickupStallId={setPickupStallId}
          stallShort={stallShort}
          pickupClosed={pickupClosed}
          deliveryClosed={deliveryClosed}
          orderingClosed={orderingClosed}
          stallsDone={stallsDone}
          stallsPickupClosed={stallsPickupClosed}
          fridayLabel={cartFriday ? fridayName(cartFriday) : null}
         />
       </Dialog>
    </div>
  );
}
