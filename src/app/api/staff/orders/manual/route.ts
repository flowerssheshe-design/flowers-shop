import { tidyPhone } from "@/lib/customer-phone";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { approvesOrders } from "@/lib/staff/access";
import { getServerSettings } from "@/lib/settings-server";
import { getStoreMode, isRealtimeMode } from "@/lib/storeMode";
import { orderTypeForMode } from "@/lib/staff/owner/store-mode";
import { currentBusinessWeek } from "@/lib/staff/week";
import { ONLY_THIS_FRIDAY, orderableFridays, fridayOfWeek, ordersHaveFriday } from "@/lib/staff/order-week";
import { ORDER_COLUMNS, normalizeOrder } from "@/lib/staff/ops/orders";
import { customersFromOrders, itemsTotal, manualStatus, priceManualItems } from "@/lib/staff/ops/order-edit";
import { getUserOrderStats } from "@/lib/auth";
import { takeOrderStock } from "@/lib/staff/ops/stall-split-server";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** "+ הזמנה חדשה", existing customer: search past customers by name or phone. */
export async function GET(req: Request) {
  const guard = await requireStaff("orders");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const params = new URL(req.url).searchParams;
  const q = (params.get("q") ?? "").slice(0, 60);
  // A chosen customer with an account: the discount the website would give them.
  const forUser = params.get("for");
  if (forUser) {
    if (!z.string().uuid().safeParse(forUser).success) return jsonError("לקוח לא תקין", 400);
    try {
      const stats = await getUserOrderStats(forUser);
      return NextResponse.json({ discountPercent: stats.discountPercent });
    } catch (e) {
      return serverError(e, "manual order discount");
    }
  }
  try {
    const admin = createAdminClient();
    const [{ data, error }, products, settings] = await Promise.all([
      admin
        .from("orders")
        .select("customer_name, customer_phone, delivery_address, user_id, created_at")
        .neq("order_type", "stall")
        .order("created_at", { ascending: false })
        .limit(5000),
      admin.from("products").select("id, title, price_standard, is_active").eq("is_active", true).order("sort_order").order("title"),
      getServerSettings(),
    ]);
    if (error) return serverError(error, "manual order customers");
    return NextResponse.json({
      customers: q.trim().length >= 2 ? customersFromOrders(data ?? [], q) : [],
      memberPercent: Number(settings.member_discount_percent) || 0,
      products: (products.data ?? []).map((p) => ({ id: String(p.id), title: String(p.title), price: Number(p.price_standard) || 0 })),
    });
  } catch (e) {
    return serverError(e, "manual order customers");
  }
}

const Body = z.object({
  customer_name: z.string().trim().min(2, "כתבו שם").max(100),
  customer_phone: z.string().trim().min(9, "מספר טלפון לא תקין").max(40).transform(tidyPhone),
  user_id: z.string().uuid().nullish(),
  items: z
    .array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(100), price: z.number().min(0).max(10000).nullish() }))
    .min(1, "בחרו זר")
    .max(30),
  /** A regular customer's discount; a price given for a bouquet wins over it. */
  discount_percent: z.number().min(0).max(100).nullish(),
  for_friday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  fulfillment: z.enum(["pickup", "delivery"]),
  pickup_stall_id: z.string().uuid().nullish(),
  delivery_address: z.string().trim().max(300).nullish(),
  payment_method: z.enum(["bit", "paybox", "cash"]),
  greeting_note: z.string().trim().max(1000).nullish(),
  notes: z.string().trim().max(500).nullish(),
});

/** An order taken by phone / WhatsApp, entered by the order manager. Priced on the server, with the regular customer's discount or the manager's own price. */
export async function POST(req: Request) {
  const guard = await requireStaff("orders");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;
  if (v.fulfillment === "delivery" && !v.delivery_address) return jsonError("כתבו כתובת למשלוח", 400);
  if (v.fulfillment === "pickup" && !v.pickup_stall_id) return jsonError("בחרו דוכן לאיסוף", 400);

  try {
    const admin = createAdminClient();
    // One round for everything the order needs.
    const [settings, mode, hasFriday, productsRes, pointsRes] = await Promise.all([
      getServerSettings(),
      getStoreMode(),
      ordersHaveFriday(admin),
      admin.from("products").select("id, title, price_standard").in("id", v.items.map((i) => i.productId)),
      v.fulfillment === "delivery" ? admin.from("stalls").select("*").eq("is_active", true).order("sort_order") : null,
    ]);
    const priced = priceManualItems(v.items, (productsRes.data ?? []) as { id: string; title: string; price_standard: number }[], v.discount_percent ?? 0);
    if (priced.missing.length > 0 || priced.items.length === 0) return jsonError("אחד הזרים לא נמצא", 400);
    const thisWeek = currentBusinessWeek(settings).weekStart;
    const thisFriday = fridayOfWeek(thisWeek);
    const forFriday = v.for_friday && v.for_friday >= thisFriday ? v.for_friday : thisFriday;
    if (forFriday !== thisFriday && !hasFriday) return jsonError("כדי להזמין לשישי אחר צריך להריץ את מיגרציה 058", 409);
    if (!orderableFridays(thisWeek, true).includes(forFriday)) return jsonError(ONLY_THIS_FRIDAY, 400);
    const later = forFriday !== thisFriday;
    const fee = v.fulfillment === "delivery" ? Number(settings.delivery_fee) || 0 : 0;
    let stallId = v.pickup_stall_id ?? null;
    if (v.fulfillment === "delivery") {
      stallId = ((pointsRes?.data ?? []) as { id: string; is_delivery_point?: boolean }[]).find((s) => s.is_delivery_point)?.id ?? null;
    }
    const status = manualStatus(v.payment_method, v.fulfillment);
    const row: Record<string, unknown> = {
      user_id: v.user_id ?? null,
      customer_name: v.customer_name,
      customer_phone: v.customer_phone,
      delivery_address: v.fulfillment === "delivery" ? v.delivery_address : null,
      items: priced.items,
      total_amount: itemsTotal(priced.items, fee),
      delivery_type: v.fulfillment,
      fulfillment_type: v.fulfillment,
      delivery_fee: fee,
      is_member: (v.discount_percent ?? 0) > 0,
      notes: v.notes || null,
      greeting_note: v.greeting_note || null,
      payment_method: v.payment_method,
      status,
      // Cash at pickup needs no payment check (as on the website): nobody "approved" it unless an approver took it.
      approved_by: status === "approved" && approvesOrders(guard.session.employee) ? guard.session.employee.id : null,
      inventory_deducted: false,
      order_type: later ? "preorder" : orderTypeForMode(mode),
      pickup_stall_id: stallId,
      ...(hasFriday ? { for_friday: forFriday } : {}),
    };
    const { data, error } = await admin.from("orders").insert(row).select(ORDER_COLUMNS).single();
    if (error || !data) return serverError(error, "manual order insert");
    const id = String((data as unknown as { id: string }).id);

    // This Friday, live: the bouquets are held right away, like a website order.
    if (!later && isRealtimeMode(mode)) {
      const taken = await takeOrderStock(admin, priced.items, stallId);
      if (!taken.ok) {
        await admin.from("orders").delete().eq("id", id);
        return jsonError(`"${taken.title}" אזל. אפשר לבחור דוכן אחר, זר אחר או שישי אחר.`, 409);
      }
      await admin
        .from("orders")
        .update({ inventory_deducted: true, ...(taken.stallDeducted ? { stall_stock_deducted: true } : {}) })
        .eq("id", id);
    }
    return NextResponse.json({ order: normalizeOrder(data as unknown as Record<string, unknown>, new Map()) }, { status: 201 });
  } catch (e) {
    return serverError(e, "manual order POST");
  }
}
