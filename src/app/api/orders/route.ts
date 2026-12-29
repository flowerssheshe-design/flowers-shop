import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { cleanPhone } from "@/lib/customer-phone";
import { getUserOrderStats } from "@/lib/auth";
import { getServerSettings } from "@/lib/settings-server";
import { priceCart, type PricingProduct } from "@/lib/pricing";
import { cookies } from "next/headers";
import { sendOrderThanks } from "@/lib/staff/marketing/order-thanks";
import { getStoreMode, isRealtimeMode } from "@/lib/storeMode";
import { autoMarkSupplierOrderIfDue } from "@/lib/staff/owner/supplier-server";
import { orderTypeForMode } from "@/lib/staff/owner/store-mode";
import { TRACKING_COOKIE, resolveTrackingLinkId } from "@/lib/staff/owner/tracking";
import { loadStallSplit, takeOrderStock, type StallSplitState } from "@/lib/staff/ops/stall-split-server";
import { deliveryStallFor, shortItem } from "@/lib/staff/ops/stall-split";
import { notifyManagersOfNewOrder, notifyStallOfNewOrder } from "@/lib/staff/work/new-order-push";
import { orderLinkToken } from "@/lib/order-link";
import { formatILS } from "@/lib/utils";
import { currentBusinessWeek, israelWeekday } from "@/lib/staff/week";
import { ordersHaveFriday } from "@/lib/staff/order-week";
import { laterFridays, pickFriday, shortDate, sellsFromWholeOrder, sitePhase, siteWeek } from "@/lib/site-week";
import { clientIp, rateLimit } from "@/lib/staff/marketing/rate-limit";
import type { Order } from "@/types";

async function readCookie(name: string): Promise<string | undefined> {
  try {
    return (await cookies()).get(name)?.value;
  } catch {
    return undefined;
  }
}

/** True when an insert failed only because a staff-system column is missing (migration 031 not run yet). */
function isMissingStaffColumn(error: unknown): boolean {
  const e = error as { message?: string; details?: string } | null;
  const text = `${e?.message ?? ""} ${e?.details ?? ""}`;
  return /order_type|tracking_link_id|pickup_stall_id/.test(text);
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// Client-sent `price`, `total_amount`, `delivery_fee` and `is_member` are
// accepted for backward compatibility but never trusted: the server re-prices
// the cart from the DB. `total_amount` is only used to detect a stale cart.
const PRICE_TOLERANCE = 0.5;

/** New orders per IP address per window (a family may order a few in a row). */
const ORDER_LIMIT = 10;
const ORDER_WINDOW_MS = 10 * 60 * 1000;

const CartItemSchema = z.object({
  productId: z.string().uuid(),
  title: z.string().min(1).max(200),
  qty: z.number().int().min(1).max(999),
  price: z.number().min(0).max(100000),
  image_url: z.string().url().nullish(),
});

const BodySchema = z.object({
  customer_name: z.string().min(2).max(100),
  customer_phone: z.string().min(8).max(40),
  delivery_address: z.string().max(300).nullish(),
  items: z.array(CartItemSchema).min(1).max(50),
  total_amount: z.number().min(0).max(1000000),
  delivery_type: z.enum(["pickup", "delivery"]),
  delivery_fee: z.number().min(0).max(10000),
  is_member: z.boolean(),
  notes: z.string().max(500).nullish(),
  fulfillment_type: z.enum(["delivery", "pickup"]).optional(),
  payment_method: z.enum(["bit", "paybox", "cash"]).optional(),
  greeting_note: z.string().max(1000).nullish(),
  /** The stall the customer picks the order up from (when stalls are pickup points). */
  pickup_stall_id: z.string().uuid().nullish(),
  /** The Friday the order is for: this one (default) or up to 3 ahead. */
  for_friday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});

export async function POST(req: Request) {
  if (!SUPABASE_CONFIGURED) {
    return NextResponse.json(
      { error: "המערכת אינה מוגדרת כרגע. נסו שוב מאוחר יותר." },
      { status: 503 },
    );
  }

  // Stops a bot from filling the week with fake orders (and, on Friday, taking all the stock).
  if (!rateLimit(`order:${clientIp(req)}`, ORDER_LIMIT, ORDER_WINDOW_MS)) {
    return NextResponse.json(
      { error: "נשלחו הרבה הזמנות בזמן קצר. נסו שוב בעוד כמה דקות או התקשרו אלינו." },
      { status: 429 },
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "גוף הבקשה אינו תקין" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "נתוני ההזמנה אינם תקינים", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const body = parsed.data;
  // Kept in one form, however it was typed.
  const phone = cleanPhone(body.customer_phone);
  if (!phone) return NextResponse.json({ error: "מספר הטלפון לא תקין" }, { status: 400 });
  body.customer_phone = phone;
  if (body.delivery_type === "delivery" && !body.delivery_address) {
    return NextResponse.json(
      { error: "יש להזין כתובת למשלוח" },
      { status: 400 },
    );
  }

  // Cash is paid at the stall; the courier never collects money.
  if (body.payment_method === "cash" && (body.delivery_type === "delivery" || body.fulfillment_type === "delivery")) {
    return NextResponse.json(
      { error: "תשלום במזומן אפשרי רק באיסוף עצמי. למשלוח בחרו תשלום בביט." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let status: Order["status"] = "pending_payment";
  if (body.payment_method === "cash" && (body.fulfillment_type ?? body.delivery_type) === "pickup") {
    status = "approved";
  }

  // Server-side pricing: products from the DB, discount from the logged-in
  // user, delivery fee from system settings.
  let products: (PricingProduct & { is_active: boolean })[];
  try {
    const admin = createAdminClient();
    const ids = Array.from(new Set(body.items.map((it) => it.productId)));
    const { data, error } = await admin
      .from("products")
      // "*" so show_on_site (migration 046) is read when it exists.
      .select("*")
      .in("id", ids);
    if (error) {
      console.error("Order products lookup error:", error);
      return NextResponse.json(
        { error: "שגיאת שרת פנימית" },
        { status: 500 },
      );
    }
    products = ((data ?? []) as (PricingProduct & { is_active: boolean; show_on_site?: boolean })[])
      .filter((p) => p.is_active && p.show_on_site !== false);
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "שגיאת שרת פנימית" },
      { status: 500 },
    );
  }

  let discountPercent = 0;
  if (user) {
    try {
      const stats = await getUserOrderStats(user.id);
      discountPercent = stats.discountPercent;
    } catch {
      discountPercent = 0;
    }
  }

  const settings = await getServerSettings();

  const deliveryFee =
    body.delivery_type === "delivery" ? Number(settings.delivery_fee) || 0 : 0;

  const priced = priceCart(products, body.items, discountPercent, deliveryFee);
  if (priced.missing.length > 0) {
    return NextResponse.json(
      { error: "אחד המוצרים אינו זמין יותר" },
      { status: 400 },
    );
  }
  if (Math.abs(body.total_amount - priced.total) > PRICE_TOLERANCE) {
    return NextResponse.json(
      { error: "המחירים התעדכנו. רעננו את הדף ונסו שוב." },
      { status: 409 },
    );
  }
  const qualifies = discountPercent > 0;

  // The week phase (or the owner's override) decides the order type:
  // pre-orders feed the supplier order, live orders come out of stock.
  // Live stock exists only once the supplier order is marked; do it if due.
  await autoMarkSupplierOrderIfDue(createAdminClient());
  const storeMode = await getStoreMode();

  // Pickup point and per-stall stock. If the split can't be loaded (e.g. the DB
  // isn't migrated yet), fall back to one general pickup address and the general stock.
  let split: StallSplitState | null = null;
  try {
    split = await loadStallSplit(createAdminClient());
  } catch (e) {
    console.error("Order stall split load failed (falling back to general stock):", e);
  }

  // Which Friday (docs/stock-plan.md §5.1): this one, or up to 3 ahead. A later
  // Friday is a pre-order with no stock limit; once the stalls closed, only later ones.
  // Before migration 058 an order can't say its Friday: everything stays as it was.
  const hasFriday = await ordersHaveFriday(createAdminClient());
  if (!hasFriday && split?.noOrders) {
    return NextResponse.json({ error: "הדוכנים נסגרו להיום, ולכן לא ניתן להזמין כרגע." }, { status: 409 });
  }
  const phase = sitePhase({ mode: storeMode, weekday: israelWeekday(), stallsDone: split?.noOrders === true });
  const site = siteWeek(currentBusinessWeek(settings).weekStart, !hasFriday && phase === "closed" ? "live" : phase);
  const forFriday = pickFriday(site, body.for_friday);
  if (!forFriday) {
    return NextResponse.json(
      {
        error:
          site.phase === "closed"
            ? `הדוכנים נסגרו להיום. ${laterFridays(site) ? "אפשר להזמין לשישי הבא." : "ההזמנות לשישי הבא ייפתחו בקרוב."}`
            : laterFridays(site)
              ? "אפשר להזמין לשישי הקרוב או עד 3 שבועות קדימה. רעננו את הדף ונסו שוב."
              : "כרגע אפשר להזמין רק לשישי הקרוב. רעננו את הדף ונסו שוב.",
      },
      { status: 400 },
    );
  }
  const later = forFriday !== site.thisFriday;
  if (later && !hasFriday) {
    return NextResponse.json(
      { error: `עדיין אי אפשר להזמין לשישי ${shortDate(forFriday)} באתר. אפשר להתקשר אלינו או לשלוח וואטסאפ.` },
      { status: 409 },
    );
  }
  const isRealtime = !later && isRealtimeMode(storeMode);
  const orderType = later ? "preorder" : orderTypeForMode(storeMode);

  // The owner can turn off same-day pickup / delivery on Friday itself.
  if (!later && israelWeekday() === 5) {
    if (body.delivery_type === "delivery" && !settings.friday_delivery) {
      return NextResponse.json({ error: `היום (שישי) אין משלוחים. אפשר לבחור איסוף עצמי${laterFridays(site) ? " או שישי אחר" : ""}.` }, { status: 400 });
    }
    if (body.delivery_type === "pickup" && !settings.friday_pickup) {
      return NextResponse.json({ error: `היום (שישי) אין איסוף עצמי מהאתר. אפשר לבחור משלוח${laterFridays(site) ? " או שישי אחר" : ""}.` }, { status: 400 });
    }
  }

  const configuredPickup = (split?.stalls ?? []).filter((s) => s.is_pickup_point);
  // A stall that closed today still takes orders for a later Friday.
  const pickupPoints = later ? configuredPickup : configuredPickup.filter((s) => !split?.closedForOrders.has(s.id));
  let pickupStallId: string | null = null;
  if (body.delivery_type === "pickup" && configuredPickup.length > 0) {
    if (pickupPoints.length === 0) {
      return NextResponse.json({ error: "דוכני האיסוף נסגרו להיום. אפשר לבחור משלוח." }, { status: 409 });
    }
    const chosen = pickupPoints.find((s) => s.id === body.pickup_stall_id);
    if (!chosen) {
      return NextResponse.json({ error: "בחרו מאיזה דוכן לאסוף את ההזמנה" }, { status: 400 });
    }
    pickupStallId = chosen.id;
  }
  // Until Thursday the website sells from the whole supplier order, not from
  // one stall's share of the split (docs/stock-plan.md §6); Friday: per stall.
  const wholeOrder = !later && sellsFromWholeOrder(site.phase);
  // Delivery: the courier takes the bouquets from a delivery-point stall (if any).
  let deliveryStallId: string | null = null;
  if (body.delivery_type === "delivery" && split && (later || wholeOrder)) {
    deliveryStallId = split.stalls.find((s) => s.is_delivery_point)?.id ?? null;
  } else if (body.delivery_type === "delivery" && split) {
    const d = deliveryStallFor(split.stalls, split.split, priced.items, split.closedForOrders);
    if (d === null) {
      // Pre-orders aren't limited by stock: just take the first delivery point.
      if (isRealtime) {
        return NextResponse.json({ error: "אחד הזרים אזל למשלוחים. אפשר לבחור איסוף עצמי או להוריד את הכמות." }, { status: 409 });
      }
      deliveryStallId = split.stalls.find((s) => s.is_delivery_point && !split!.closedForOrders.has(s.id))?.id ?? null;
    } else if (d) {
      deliveryStallId = d;
    }
  }
  // The stall the bouquets come from (pickup there, or the courier takes them from there).
  const sourceStallId = pickupStallId ?? deliveryStallId;

  if (isRealtime && split && (wholeOrder || !deliveryStallId)) {
    const where = wholeOrder ? "general" : body.delivery_type === "delivery" ? "delivery" : pickupStallId ?? "general";
    const short = shortItem(split.split, priced.items, where);
    if (short) {
      const stallName = pickupStallId && !wholeOrder ? pickupPoints.find((s) => s.id === pickupStallId)?.name : null;
      return NextResponse.json(
        {
          error: stallName
            ? `"${short.title}" אזל ב${stallName}. אפשר לבחור דוכן אחר או להוריד את הכמות.`
            : `המוצר "${short.title}" אזל מהמלאי`,
        },
        { status: 409 },
      );
    }
  }

  // Marketing attribution: only an existing, active tracking link is stored.
  let trackingLinkId: string | null = null;
  const refCookie = await readCookie(TRACKING_COOKIE);
  if (refCookie) {
    trackingLinkId = await resolveTrackingLinkId(createAdminClient(), refCookie);
  }

  // Step 1: Create the order first (without deducting stock).
  // Stock is only deducted for orders that are already confirmed (approved),
  // i.e. cash pickup orders. For pending_payment (bit/paybox), stock is
  // deducted later when the admin confirms payment (status → approved).
  let orderData: Order;
  try {
    const admin = createAdminClient();
    const baseRow = {
      user_id: user?.id ?? null,
      customer_name: body.customer_name,
      customer_phone: body.customer_phone,
      delivery_address: body.delivery_address ?? null,
      items: priced.items,
      total_amount: priced.total,
      delivery_type: body.delivery_type,
      delivery_fee: priced.deliveryFee,
      is_member: qualifies,
      notes: body.notes ?? null,
      status,
      fulfillment_type: body.fulfillment_type ?? body.delivery_type,
      payment_method: body.payment_method ?? null,
      greeting_note: body.greeting_note ?? null,
      inventory_deducted: false,
    };
    let { data, error } = await admin
      .from("orders")
      .insert({
        ...baseRow,
        order_type: orderType,
        tracking_link_id: trackingLinkId,
        pickup_stall_id: sourceStallId,
        ...(hasFriday ? { for_friday: forFriday } : {}),
      })
      .select("*")
      .single();
    if (error && /pickup_stall_id/.test(`${error.message ?? ""} ${error.details ?? ""}`)) {
      // Before migration 043: no pickup stall column yet.
      ({ data, error } = await admin
        .from("orders")
        .insert({ ...baseRow, order_type: orderType, tracking_link_id: trackingLinkId })
        .select("*")
        .single());
    }
    if (error && isMissingStaffColumn(error)) {
      // DB not migrated yet: still take the order.
      ({ data, error } = await admin.from("orders").insert(baseRow).select("*").single());
    }

    if (error || !data) {
      console.error("Order insert error:", error);
      return NextResponse.json(
        { error: "שמירת ההזמנה נכשלה. נסו שוב." },
        { status: 500 },
      );
    }
    orderData = data as Order;
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "שגיאת שרת פנימית" },
      { status: 500 },
    );
  }

  // Step 2: Deduct stock at creation for all orders in realtime mode.
  // This reserves the stock immediately (prevents overselling) and ensures
  // the stall staff see reduced stock right away.
  // In pre-order mode, stock is not tracked — no deduction.
  const shouldDeductAtCreation =
    isRealtime && priced.items.length > 0;

  if (shouldDeductAtCreation) {
    const admin = createAdminClient();
    const taken = await takeOrderStock(admin, priced.items, sourceStallId);
    if (!taken.ok) {
      await admin.from("orders").delete().eq("id", orderData.id);
      return NextResponse.json(
        { error: `המוצר "${taken.title}" אזל מהמלאי` },
        { status: 409 },
      );
    }
    const flags: Record<string, boolean> = { inventory_deducted: true };
    if (taken.stallDeducted) flags.stall_stock_deducted = true;
    await admin.from("orders").update(flags).eq("id", orderData.id);
    orderData.inventory_deducted = true;
  }

  // Step 3: Update user profile (non-fatal)
  if (user) {
    try {
      const admin = createAdminClient();
      await admin
        .from("profiles")
        .update({
          full_name: body.customer_name,
          phone: body.customer_phone,
          address:
            body.delivery_type === "delivery"
              ? body.delivery_address ?? null
              : undefined,
        })
        .eq("id", user.id);
    } catch {
      // non-fatal
    }
  }

  // Fire-and-forget; the automations cron catches anything this misses.
  void sendOrderThanks(orderData.id);

  // Friday, stall open: the sellers there get "new order, set it aside" on their phone.
  // Any day: the people who approve orders get a notification too.
  // Awaited briefly (a serverless function may stop right after the answer), never fails the order.
  try {
    const info = {
      customerName: body.customer_name,
      items: priced.items.map((i) => ({ title: i.title, qty: i.qty })),
      delivery: (body.fulfillment_type ?? body.delivery_type) === "delivery",
      paid: status === "approved" && body.payment_method !== "cash",
      cash: body.payment_method === "cash",
    };
    const notify = async () => {
      const admin = createAdminClient();
      const told = later ? [] : await notifyStallOfNewOrder(admin, { ...info, stallId: sourceStallId });
      await notifyManagersOfNewOrder(admin, { ...info, total: formatILS(priced.total), friday: shortDate(forFriday) }, told);
    };
    await Promise.race([
      notify(),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch (e) {
    console.error("new order push:", e);
  }

  // The customer's own link to this order (null when the server has no secret).
  return NextResponse.json({ order: orderData, link: orderLinkToken(orderData.id) }, { status: 201 });
}
