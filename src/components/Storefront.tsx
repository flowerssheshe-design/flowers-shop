"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Loader2,
  LogIn,
  ShoppingBag,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  Truck,
  User as UserIcon,
  Phone as PhoneIcon,
  Phone,
  Mail,
  Clock,
  MapPin,
  Gift,
  MessageSquare,
  Zap,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProductGrid } from "@/components/ProductGrid";
import { SiteHeader } from "@/components/SiteHeader";
import { OrderConfirmation } from "@/components/OrderConfirmation";
import { LoginDialog } from "@/components/LoginDialog";
import { AccountUpsellDialog } from "@/components/AccountUpsellDialog";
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
import { nextFriday, shortDate, stockLimited, type SiteWeek } from "@/lib/site-week";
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
  const [upsellOpen, setUpsellOpen] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<Order | null>(null);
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
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"bit" | "paybox" | "cash" | "">("");
  const [greetingNote, setGreetingNote] = useState("");

  // Stall status toast state — hidden only for the current render session.
  // The toast always reappears on every page refresh; dismissal is
  // in-session only and never persisted to storage.
  const [showStallToast, setShowStallToast] = useState(false);
  const [prevStallOpen, setPrevStallOpen] = useState(isStallOpen);
  const isInitialLoadRef = useRef(true);

  useEffect(() => {
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
      // On initial load (including page refresh), always show the toast.
      setShowStallToast(true);
      setPrevStallOpen(isStallOpen);
      return;
    }
    // When the stall status changes (e.g. from the admin panel), show the
    // toast again regardless of prior state.
    if (!storeModeLoading && prevStallOpen !== isStallOpen) {
      setShowStallToast(true);
      setPrevStallOpen(isStallOpen);
    }
  }, [isStallOpen, storeModeLoading, prevStallOpen]);

  function dismissStallToast() {
    setShowStallToast(false);
  }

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
    // The page brought the first answer: the next one comes with the polling.
    if (!first) fetchStock();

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
    setLiveProducts(products);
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
    setDeliveryType(saved.checkout.deliveryType);
    setPaymentMethod(saved.checkout.paymentMethod);
    setCheckoutOpen(true);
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
  const removeFromCart = (id: string) => onQtyChange(id, 0);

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
  if (phone.trim().length < 9) missing.push("טלפון (לפחות 9 ספרות)");
  if (deliveryType === "delivery" && address.trim().length < 4) missing.push("כתובת למשלוח");
  if (paymentMethod === "") missing.push("אמצעי תשלום");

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
      const data = (await res.json()) as { order: Order };
      setSubmittedOrder(data.order);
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

  function openCheckout() {
    if (cartItems.length === 0) return;
    if (!user) {
      saveOrderState({
        qty,
        friday: cartFridayPick,
        checkout: {
          name,
          phone,
          address,
          notes,
          deliveryType,
          paymentMethod,
        },
      });
      setUpsellOpen(true);
      return;
    }
    setSubmitError(null);
    setCheckoutOpen(true);
    setCartOpen(false);
  }

  function continueAsGuest() {
    setUpsellOpen(false);
    setCartOpen(false);
    setSubmitError(null);
    setCheckoutOpen(true);
  }

  if (submittedOrder) {
    return (
      <main className="min-h-screen bg-background">
        <SiteHeader cartCount={0} onCartClick={() => undefined} user={user} hasSubmittedOrder />
        <OrderConfirmation
          paymentMethod={submittedOrder.payment_method}
          order={submittedOrder}
          bitNumber={settings.bit_number}
          payboxNumber={settings.paybox_number}
        />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background pb-28">
      <SiteHeader
        cartCount={cartCount}
        onCartClick={() => setCartOpen(true)}
        user={user}
        hasSubmittedOrder={!!submittedOrder}
      />

      {/* Store / Products (short intro so the first bouquet shows right away) */}
      {/* On phones the floating stall notice sits where the title is: leave room under it while it shows. */}
      <section
        id="store"
        className={`container scroll-mt-32 pb-10 sm:pt-8 ${
          showStallToast && !storeModeLoading ? "pt-[7.75rem]" : "pt-5"
        }`}
      >
        <div className="mb-5 text-center">
          <h1 className="brand-serif text-2xl font-bold leading-tight text-primary sm:text-3xl">
            זרים לכבוד שבת קודש
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {site?.phase === "closed"
              ? "הדוכנים נסגרו להיום. ששישי הבא לא יפתיע? אפשר כבר להזמין."
              : site?.phase === "friday"
                ? "זמין עכשיו בדוכנים · איסוף עצמי או משלוח עד הבית"
                : site?.phase === "live"
                  ? `זמין לשישי הקרוב (${shortDate(site.thisFriday)}) · איסוף עצמי או משלוח עד הבית`
                  : "הזמנה מראש · איסוף עצמי או משלוח עד הבית"}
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
          <h3 className="brand-serif text-center text-2xl font-bold text-primary sm:text-3xl">
            אודות לתת מהלב
          </h3>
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

      {/* Contact Information */}
      <section id="contact" className="container scroll-mt-32 py-10">
        <div className="mx-auto max-w-3xl">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-primary/10 bg-card p-4">
              <h2 className="mb-3 font-semibold text-primary">פרטי התקשרות</h2>
              <ul className="space-y-2 text-sm">
                <li className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-primary/70" />
                  <a href={`tel:${settings.business_phone}`} className="hover:text-primary">
                    {settings.business_phone}
                  </a>
                </li>
                <li className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-primary/70" />
                  <a href={`mailto:${settings.business_email}`} className="hover:text-primary">
                    {settings.business_email}
                  </a>
                </li>
                <li className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-primary/70" />
                  <span>{settings.business_hours}</span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-primary/10 bg-card p-4">
              <h2 className="mb-3 font-semibold text-primary">איסוף עצמי</h2>
              <ul className="space-y-2 text-sm">
                {pickupPoints.length > 0 ? (
                  pickupPoints.map((p) => (
                    <li key={p.id} className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-4 w-4 text-primary/70" />
                      <span>
                        {p.name}
                        {p.location ? ` – ${p.location}` : ""}
                      </span>
                    </li>
                  ))
                ) : (
                  <li className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 text-primary/70" />
                    <span>{settings.pickup_address}</span>
                  </li>
                )}
                <li className="flex items-start gap-2">
                  <StoreIcon className="mt-0.5 h-4 w-4 text-primary/70" />
                  <span>
                    איסוף זמין ביום שישי, {settings.pickup_hours}
                  </span>
                </li>
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                {pickupPoints.length > 1
                  ? "בחרו באיסוף עצמי בהזמנה ובחרו מאיזה דוכן לאסוף."
                  : "בחרו באיסוף עצמי בהזמנה, ואנו נכין את ההזמנה לאיסוף בכתובת הנ״ל."}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Floating cart bar (mobile) */}
      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-primary/15 bg-background/95 p-3 backdrop-blur md:hidden">
          <Button
            className="w-full rounded-full"
            size="lg"
            onClick={() => setCartOpen(true)}
          >
            פתח עגלה ({cartCount}) · {formatILS(total)}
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
          onRemove={removeFromCart}
          onCheckout={openCheckout}
          onContinue={() => setCartOpen(false)}
          fridays={site?.fridays ?? []}
          cartFriday={cartFriday}
          fridayName={fridayName}
          onPickFriday={setCartFridayPick}
          shortTitles={cartShort}
          nextFriday={site ? nextFriday(site) : null}
        />
      </Dialog>

      {/* A sold-out bouquet while the cart is for this Friday: one Friday per order. */}
      <Dialog open={moveAsk !== null} onOpenChange={(o) => !o && setMoveAsk(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>הזר הזה אזל לשישי הקרוב</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 p-4 pt-0 text-sm">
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
          onOrderNextFriday={(p) => {
            setRequestFor(null);
            addToCart(p.id, true);
          }}
        />
      )}

      {/* Login Modal (gated checkout) */}
      <LoginDialog
        open={loginOpen}
        onOpenChange={setLoginOpen}
        reason="הזמנה דורשת התחברות"
        initialMode={loginMode}
        onSuccess={() => {
          setLoginOpen(false);
          saveOrderState({
            qty,
            friday: cartFridayPick,
            checkout: {
              name,
              phone,
              address,
              notes,
              deliveryType,
              paymentMethod,
            },
          });
          window.location.href = "/?restoreOrder=1";
        }}
      />

      {/* Account upsell for guest checkout */}
      <AccountUpsellDialog
        open={upsellOpen}
        onOpenChange={setUpsellOpen}
        cartSubtotal={subtotal}
        onCreateAccount={() => {
          setUpsellOpen(false);
          setLoginMode("register");
          setLoginOpen(true);
        }}
        onLogin={() => {
          setUpsellOpen(false);
          setLoginMode("login");
          setLoginOpen(true);
        }}
        onContinueAsGuest={continueAsGuest}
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
          submitOrder={submitOrder}
          submitting={submitting}
          submitError={submitError}
          qualifiesForMember={qualifiesForMember}
          discountPercent={discountPercent}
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
      {/* Stall Status Badge - Top-Right (floating) */}
      {showStallToast && !storeModeLoading && (
        <div className="fixed top-28 right-4 z-40 animate-slide-down" role="status" aria-live="polite">
          <div
            className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-medium shadow-lg backdrop-blur-sm border transition-all ${
              isStallOpen
                ? "bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-300/50 dark:border-emerald-700/50 text-emerald-800 dark:text-emerald-300"
                : "bg-gray-50/95 dark:bg-gray-950/95 border-gray-300/50 dark:border-gray-700/50 text-gray-700 dark:text-gray-300"
            }`}
          >
            <span className="text-lg" aria-hidden="true">{isStallOpen ? "🏪" : "🔒"}</span>
            <span>
              {isStallOpen
                ? "הדוכן פתוח! בואו לבקר"
                : orderingClosed
                  ? stallsDone
                    ? "הדוכנים נסגרו להיום — לא ניתן להזמין כרגע"
                    : "לא ניתן להזמין מהאתר כרגע"
                  : "הדוכנים סגורים כרגע — אפשר להמשיך להזמין באתר"}
            </span>
            <button
              onClick={dismissStallToast}
              className="ml-2 flex shrink-0 items-center justify-center rounded-full bg-black/10 dark:bg-white/10 p-2.5 transition hover:bg-black/20 dark:hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
              aria-label="סגור"
              style={{ minHeight: 44, minWidth: 44 }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      <style jsx>{`
        @keyframes slide-down {
          from {
            opacity: 0;
            transform: translateY(-100%);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .animate-slide-down {
          animation: slide-down 0.3s ease-out forwards;
        }
      `}</style>
    </main>
  );
}

type CartDrawerProps = {
  cartItems: CartItem[];
  subtotal: number;
  total: number;
  deliveryType: DeliveryType;
  onRemove: (id: string) => void;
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
};

function CartDrawer({
  cartItems,
  subtotal,
  total,
  deliveryType,
  onRemove,
  onCheckout,
  onContinue,
  fridays,
  cartFriday,
  fridayName,
  onPickFriday,
  shortTitles,
  nextFriday: next,
}: CartDrawerProps) {
  const settings = useSystemSettings();
  return (
    <DialogContent className="flex max-w-md flex-col gap-0 p-0">
      <DialogHeader>
        <DialogTitle>העגלה שלי ({cartItems.length})</DialogTitle>
      </DialogHeader>

      <div className="flex-1 overflow-y-auto p-4">
        {cartItems.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            <ShoppingBag className="mx-auto mb-2 h-8 w-8 text-primary/40" />
            העגלה ריקה. הוסיפו מוצרים מהקטלוג.
          </div>
        ) : (
          <>
            {cartFriday && (
              <div className="mb-3 space-y-2 rounded-xl border border-primary/15 bg-primary/5 p-3">
                <p className="text-sm font-medium">לאיזה שישי?</p>
                {fridays.length > 1 ? (
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="לאיזה שישי">
                    {fridays.map((f) => (
                      <button
                        key={f}
                        type="button"
                        role="radio"
                        aria-checked={f === cartFriday}
                        onClick={() => onPickFriday(f)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                          f === cartFriday ? "border-primary bg-primary text-primary-foreground" : "border-primary/20 bg-card hover:bg-accent"
                        }`}
                      >
                        {fridayName(f)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{fridayName(cartFriday)}</p>
                )}
                {shortTitles.length > 0 && (
                  <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                    {shortTitles.join(", ")} {shortTitles.length > 1 ? "אזלו" : "אזל"} לשישי הזה.
                    {next && (
                      <button type="button" className="ms-1 font-semibold underline" onClick={() => onPickFriday(next)}>
                        להעביר לשישי הבא
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <ul className="divide-y divide-primary/10">
              {cartItems.map((it) => (
                <li
                  key={it.productId}
                  className="flex items-center justify-between py-3 text-sm"
                >
                  <div className="flex-1">
                    <div className="font-medium">{it.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatILS(it.price)} × {it.qty}
                      {cartFriday && ` · ל${fridayName(cartFriday)}`}
          </div>
          </div>

                        <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-primary">
                      {formatILS(it.price * it.qty)}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-full"
                      onClick={() => onRemove(it.productId)}
                      aria-label="הסר"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>

            {deliveryType === "pickup" && (
                <div className="mt-3 space-y-2 rounded-lg border border-primary/15 bg-primary/5 p-3 text-xs text-muted-foreground">
                  <p className="font-semibold text-foreground">לתשומת לבכם</p>
                  <ul className="space-y-1">
                    <li>איסוף עצמי: הזמנות יתאספו בכתובת <span className="font-medium text-foreground">{settings.pickup_address}</span></li>
                    <li>זמני איסוף (יום שישי): <span className="font-medium text-foreground">{settings.pickup_hours}</span></li>
                    <li>משלוח עד הבית בשישי: זמין בתחומי ירוחם בלבד</li>
                  </ul>
                </div>
            )}

            <div className="mt-4 space-y-2 rounded-xl border border-primary/10 bg-cream/60 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span>סה״כ ביניים</span>
                <span className="tabular-nums">{formatILS(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-primary/10 pt-2 font-bold">
                <span>סה״כ לתשלום</span>
                <span className="brand-serif text-lg text-primary tabular-nums">
                  {formatILS(total)}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                דמי משלוח יתווספו בהמשך לפי בחירת אופן ההזמנה.
              </p>
            </div>

            <div className="mt-4 flex flex-col gap-2">
              <Button
                size="lg"
                className="w-full rounded-full"
                onClick={onCheckout}
                disabled={shortTitles.length > 0}
              >
                <CheckCircle2 className="h-4 w-4" />
                המשך להזמנה
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="w-full"
                onClick={onContinue}
              >
                המשך לקניות
              </Button>
            </div>
          </>
        )}
      </div>
    </DialogContent>
  );
}

type CheckoutDialogProps = {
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
  qualifiesForMember: boolean;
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
};

type PickupPoint = { id: string; name: string; location: string | null; stock: Record<string, number> };

function CheckoutDialog(props: CheckoutDialogProps) {
  const settings = useSystemSettings();
  const {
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
    qualifiesForMember,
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
  } = props;

  const deliveryFee =
    deliveryType === "delivery" ? Number(settings.delivery_fee ?? 0) || 0 : 0;
  const total = subtotal + deliveryFee;
  // Set when the customer pressed send with something missing.
  const [triedSend, setTriedSend] = useState(false);

  return (
    <DialogContent className="flex max-h-[92vh] max-w-lg flex-col gap-0 overflow-hidden p-0">
      <DialogHeader>
        <DialogTitle>פרטי הזמנה{fridayLabel ? ` · ל${fridayLabel}` : ""}</DialogTitle>
      </DialogHeader>

      <div className="flex-1 overflow-y-auto p-4">
        {/* Delivery method */}
        <div className="space-y-2">
          <Label>אופן קבלת ההזמנה</Label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDeliveryType("pickup")}
              disabled={pickupClosed}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition ${
                deliveryType === "pickup"
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-primary/15 bg-card hover:bg-accent"
              } ${pickupClosed ? "cursor-not-allowed opacity-50" : ""}`}
            >
              <StoreIcon className="h-4 w-4" />
              איסוף עצמי
            </button>
            <button
              type="button"
              onClick={() => setDeliveryType("delivery")}
              disabled={deliveryClosed}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition ${
                deliveryType === "delivery"
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-primary/15 bg-card hover:bg-accent"
              } ${deliveryClosed ? "cursor-not-allowed opacity-50" : ""}`}
            >
              <Truck className="h-4 w-4" />
              משלוח עד הבית
              <span className="ms-1 rounded-full bg-gold/20 px-1.5 py-0.5 text-xs">
                +{formatILS(settings.delivery_fee)}
              </span>
            </button>
          </div>
        </div>

        {(pickupClosed || deliveryClosed) && (
          <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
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

        {/* Pickup point */}
        {deliveryType === "pickup" && pickupPoints.length > 0 && (
          <div className="mt-4 space-y-2">
            <Label>מאיזה דוכן לאסוף?</Label>
            <div className="space-y-2" role="radiogroup" aria-label="נקודת איסוף">
              {pickupPoints.map((p) => {
                const short = stallShort[p.id];
                const selected = pickupStallId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={Boolean(short)}
                    onClick={() => setPickupStallId(p.id)}
                    className={`flex w-full items-start gap-2 rounded-xl border p-3 text-start text-sm transition ${
                      selected
                        ? "border-primary bg-primary/10"
                        : "border-primary/15 bg-card hover:bg-accent"
                    } ${short ? "cursor-not-allowed opacity-50" : ""}`}
                  >
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary/70" />
                    <span className="min-w-0">
                      <span className="block font-medium">{p.name}</span>
                      {p.location && <span className="block text-xs text-muted-foreground">{p.location}</span>}
                      {short && <span className="block text-xs text-destructive">&quot;{short}&quot; אזל בדוכן הזה</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">איסוף ביום שישי, {settings.pickup_hours}</p>
          </div>
        )}

        {/* Recipient details */}
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="co-name">
                <UserIcon className="me-1 inline h-3.5 w-3.5" />
                שם מלא
              </Label>
              <Input
                id="co-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ישראל ישראלי"
                autoComplete="name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-phone">
                <PhoneIcon className="me-1 inline h-3.5 w-3.5" />
                טלפון
              </Label>
              <Input
                id="co-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="050-0000000"
                autoComplete="tel"
              />
            </div>
          </div>

          {deliveryType === "delivery" && (
            <div className="space-y-1.5">
              <Label htmlFor="co-address">
                <MapPin className="me-1 inline h-3.5 w-3.5" />
                כתובת למשלוח
              </Label>
              <Input
                id="co-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="רחוב, מספר בית, קומה"
                autoComplete="street-address"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="co-notes">
              <MessageSquare className="me-1 inline h-3.5 w-3.5" />
              הערות (לא חובה)
            </Label>
            <Textarea
              id="co-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="העדפות צבעים, הוראות למשלוח וכו׳"
              rows={2}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="co-greeting">
              <Gift className="me-1 inline h-3.5 w-3.5" />
              ברכה לכרטיס (לא חובה)
            </Label>
            <Textarea
              id="co-greeting"
              value={greetingNote}
              onChange={(e) => setGreetingNote(e.target.value)}
              placeholder="מה לכתוב בכרטיס שמצורף לזר"
              maxLength={1000}
              rows={3}
            />
  ﻿        </div>
        </div>


        {/* Payment method */}
        <div className='mt-4 space-y-2'>
          <Label>אמצעי תשלום</Label>
          <div className='grid grid-cols-1 gap-2'>
            <button
              type='button'
              onClick={() => setPaymentMethod("bit")}
              className={`flex items-center justify-between rounded-xl border p-3 text-sm font-medium transition ${paymentMethod === "bit"
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-primary/15 bg-card hover:bg-accent"
              }`}
            >
              <span>ביט</span>
              <span className='text-xs opacity-80'>תשלום מהיר</span>
            </button>
            <button
              type='button'
              disabled
              className='flex items-center justify-between rounded-xl border border-primary/15 bg-muted p-3 text-sm text-muted-foreground opacity-70'
            >
              <span>PayBox</span>
              <span className='text-xs'>בקרוב</span>
            </button>
            <button
              type='button'
              onClick={() => deliveryType === "pickup" && setPaymentMethod("cash")}
              disabled={deliveryType !== "pickup"}
              className={`flex items-center justify-between rounded-xl border p-3 text-sm font-medium transition ${paymentMethod === "cash"
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-primary/15 bg-card hover:bg-accent"
              } ${deliveryType !== "pickup" ? "opacity-50 cursor-not-allowed" : ""}`}
            >
              <span>מזומן</span>
              <span className='text-xs opacity-80'>באיסוף עצמי</span>
            </button>
          </div>
          {deliveryType !== "pickup" && (
            <p className='text-xs text-muted-foreground'>תשלום במזומן זמין רק לאיסוף עצמי.</p>
          )}
        </div>

        {/* Order summary */}
        <div className="mt-4 rounded-xl border border-primary/10 bg-cream/60 p-3 text-sm">
          <div className="mb-2 flex items-center justify-between font-semibold">
            <span>סיכום הזמנה ({cartItems.length})</span>
          </div>
          <ul className="divide-y divide-primary/10">
            {cartItems.map((it) => (
              <li
                key={it.productId}
                className="flex items-center justify-between py-1.5 text-sm"
              >
                <span className="truncate min-w-0">{it.title} <span className="text-muted-foreground">×{it.qty}</span></span>
                <span className="tabular-nums">
                  {formatILS(it.price * it.qty)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 space-y-1 border-t border-primary/10 pt-2">
            <div className="flex justify-between">
              <span>ביניים</span>
              <span className="tabular-nums">{formatILS(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>דמי משלוח</span>
              <span className="tabular-nums">
                {deliveryFee > 0 ? formatILS(deliveryFee) : "ללא"}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-primary/10 pt-2 font-bold">
              <span>סה״כ לתשלום</span>
              <span className="brand-serif text-lg text-primary tabular-nums">
                {formatILS(total)}
              </span>
            </div>
            {qualifiesForMember && discountPercent > 0 && (
              <div className="flex items-center gap-1 text-xs text-gold-foreground">
                <Sparkles className="h-3 w-3 text-gold" />
                הנחת קונה קבוע של {discountPercent}% הופעלה אוטומטית.
              </div>
            )}
          </div>
        </div>

        {submitError && (
          <p className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
            {submitError}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-primary/10 bg-card p-4">
        <Button
          className="w-full rounded-full aria-disabled:opacity-60"
          size="lg"
          disabled={submitting}
          aria-disabled={!canSubmit}
          onClick={() => (canSubmit ? submitOrder() : setTriedSend(true))}
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              שולח…
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4" />
              שלח הזמנה ({formatILS(total)})
            </>
          )}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={onBackToCart}
          disabled={submitting}
        >
          חזרה לעגלה
        </Button>
        {!canSubmit && missing.length > 0 && (
          <p
            role={triedSend ? "alert" : undefined}
            className={
              triedSend
                ? "rounded-md border border-destructive/40 bg-destructive/10 p-2 text-center text-sm text-destructive"
                : "text-center text-xs text-muted-foreground"
            }
          >
            חסר: {missing.join(", ")}
          </p>
        )}
      </div>
    </DialogContent>
  );
}

export function LoginPromptButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" className="rounded-full" onClick={onClick}>
      <LogIn className="h-3.5 w-3.5" />
      התחברות
    </Button>
  );
}
