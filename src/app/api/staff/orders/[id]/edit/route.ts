import { tidyPhone } from "@/lib/customer-phone";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { hasRole } from "@/lib/staff/access";
import { getServerSettings } from "@/lib/settings-server";
import { getStoreMode, isRealtimeMode } from "@/lib/storeMode";
import { currentBusinessWeek } from "@/lib/staff/week";
import { FRIDAYS_AHEAD, ONLY_THIS_FRIDAY, fridayOfWeek, ordersHaveFriday } from "@/lib/staff/order-week";
import { ORDER_COLUMNS, normalizeItems, normalizeOrder } from "@/lib/staff/ops/orders";
import { itemsTotal, repriceItems, sameItems } from "@/lib/staff/ops/order-edit";
import { moveOrderStall } from "@/lib/staff/ops/order-fix-server";
import { returnOrderStock, takeOrderStock } from "@/lib/staff/ops/stall-split-server";
import { settleAfterOrder } from "@/lib/staff/work/friday-server";
import { UUID_RE, jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(0).max(100) })).max(30).optional(),
  for_friday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  fulfillment: z.enum(["pickup", "delivery"]).optional(),
  pickup_stall_id: z.string().uuid().nullish(),
  delivery_address: z.string().trim().max(300).nullish(),
  customer_name: z.string().trim().min(2, "כתבו שם").max(100).optional(),
  customer_phone: z.string().trim().min(9, "מספר הטלפון קצר מדי").max(40).transform(tidyPhone).optional(),
  /** Owners: another price for the whole order, and how it is paid. */
  total_amount: z.number().min(0).max(100000).optional(),
  payment_method: z.enum(["bit", "paybox", "cash"]).optional(),
  greeting_note: z.string().trim().max(1000).nullish(),
  notes: z.string().trim().max(500).nullish(),
});

/**
 * "ערוך" on an open order (demo board "אחראי הזמנות" 4): quantities, the
 * Friday, pickup / delivery and stall, phone, greeting and note. Held
 * bouquets follow the change (given back, then taken again).
 * Owners also change the price and the payment, and a finished order. In a
 * cancelled order, and in one whose week closed, only the customer's details
 * and notes change here. Only what is sent changes.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff("orders");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const id = (await ctx.params).id;
  if (!UUID_RE.test(id)) return jsonError("ההזמנה לא נמצאה", 404);
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;

  try {
    const admin = createAdminClient();
    // The order and everything the edit may need, in one round.
    const [{ data: before, error: loadErr }, settings, mode, hasFriday, prodsRes, pointsRes] = await Promise.all([
      admin.from("orders").select("*").eq("id", id).maybeSingle(),
      getServerSettings(),
      getStoreMode(),
      ordersHaveFriday(admin),
      v.items ? admin.from("products").select("id, title, price_standard").in("id", v.items.map((i) => i.productId)) : null,
      v.fulfillment === "delivery" ? admin.from("stalls").select("*").eq("is_active", true).order("sort_order") : null,
    ]);
    if (loadErr) return serverError(loadErr, "order edit load");
    if (!before) return jsonError("ההזמנה לא נמצאה", 404);
    const status = String(before.status);
    const owner = hasRole(guard.session.employee, "owner");
    const open = status === "pending_payment" || status === "approved";
    if (!open && !owner) return jsonError("אפשר לערוך רק הזמנה פתוחה", 409);
    if (before.order_type === "stall") return jsonError("מכירה בדוכן מתקנים ממסך הדוכן.", 409);
    if (!owner && (v.total_amount !== undefined || v.payment_method !== undefined)) return jsonError("רק הבעלים משנים מחיר ואמצעי תשלום.", 403);
    const moves = v.items !== undefined || v.for_friday !== undefined || v.fulfillment !== undefined || v.pickup_stall_id !== undefined;
    if (!open && status !== "completed" && (moves || v.total_amount !== undefined || v.payment_method !== undefined)) {
      return jsonError(status === "cancelled" ? "ההזמנה בוטלה. קודם משחזרים אותה." : "השבוע של ההזמנה נסגר. את הכסף שלה מתקנים ב\"כסף\", בשבוע הזה.", 409);
    }

    const thisFriday = fridayOfWeek(currentBusinessWeek(settings).weekStart);
    const oldItems = normalizeItems(before.items);
    const oldStall = (before.pickup_stall_id as string | null) ?? null;
    const oldFriday = (before.for_friday as string | null | undefined) ?? thisFriday;
    const fulfillment = v.fulfillment ?? ((before.fulfillment_type ?? before.delivery_type) === "delivery" ? "delivery" : "pickup");

    let items = oldItems;
    if (v.items) {
      const r = repriceItems(oldItems, v.items, (prodsRes?.data ?? []) as { id: string; title: string; price_standard: number }[]);
      if (r.missing.length) return jsonError("אחד הזרים לא נמצא", 400);
      if (r.items.length === 0) return jsonError("בהזמנה צריך להיות לפחות זר אחד. כדי לבטל לחצו בטל הזמנה.", 400);
      items = r.items;
    }
    const friday = v.for_friday && v.for_friday >= thisFriday ? v.for_friday : oldFriday;
    if (friday !== oldFriday && !hasFriday) return jsonError("כדי להעביר לשישי אחר צריך להריץ את מיגרציה 058", 409);
    if (FRIDAYS_AHEAD === 0 && friday !== oldFriday && friday > thisFriday) return jsonError(ONLY_THIS_FRIDAY, 400);
    if (fulfillment === "delivery" && (moves || v.delivery_address !== undefined) && !(v.delivery_address !== undefined ? v.delivery_address : before.delivery_address)) return jsonError("כתבו כתובת למשלוח", 400);

    let stall = v.pickup_stall_id !== undefined ? v.pickup_stall_id : oldStall;
    if (fulfillment === "delivery" && v.fulfillment === "delivery" && before.fulfillment_type !== "delivery") {
      stall = ((pointsRes?.data ?? []) as { id: string; is_delivery_point?: boolean }[]).find((s) => s.is_delivery_point)?.id ?? null;
    }
    if (moves && fulfillment === "pickup" && !stall) return jsonError("בחרו דוכן לאיסוף", 400);

    const held = before.inventory_deducted === true;
    // A finished order holds what it held: its bouquets already left.
    const shouldHold = open ? friday === thisFriday && isRealtimeMode(mode) : held;
    const itemsChanged = !sameItems(oldItems, items);
    const update: Record<string, unknown> = {};

    if (!moves) {
      // Only details: the bouquets stay as they are.
    } else if (open && !itemsChanged && held === shouldHold && stall !== oldStall && stall && fulfillment === ((before.fulfillment_type ?? before.delivery_type) as string)) {
      // Only the stall: the existing move keeps the stall split right.
      const moved = await moveOrderStall(admin, id, stall);
      if (!moved.ok) return jsonError(moved.error, moved.status);
    } else if (itemsChanged || held !== shouldHold || stall !== oldStall) {
      if (held) await returnOrderStock(admin, oldItems, { pickupStallId: oldStall, stallDeducted: before.stall_stock_deducted === true });
      update.inventory_deducted = false;
      update.stall_stock_deducted = false;
      if (shouldHold) {
        const taken = await takeOrderStock(admin, items, stall);
        if (!taken.ok) {
          // Put the order back as it was.
          if (held) {
            const back = await takeOrderStock(admin, oldItems, oldStall);
            if (back.ok) await admin.from("orders").update({ inventory_deducted: true, stall_stock_deducted: back.stallDeducted }).eq("id", id);
          }
          return jsonError(`"${taken.title}" אזל${stall ? " בדוכן הזה" : ""}. אפשר לבחור דוכן אחר או שישי אחר.`, 409);
        }
        update.inventory_deducted = true;
        update.stall_stock_deducted = taken.stallDeducted;
      }
      update.pickup_stall_id = stall;
    }

    const wasDelivery = (before.fulfillment_type ?? before.delivery_type) === "delivery";
    const oldFee = Number(before.delivery_fee) || 0;
    // A delivery the owner gave for free stays free.
    const fee = fulfillment !== "delivery" ? 0 : wasDelivery ? oldFee : Number(settings.delivery_fee) || 0;
    Object.assign(update, {
      ...(itemsChanged ? { items } : {}),
      // A price that was set by hand stays until the bouquets or the delivery change.
      ...(v.total_amount !== undefined ? { total_amount: v.total_amount } : itemsChanged || fee !== oldFee ? { total_amount: itemsTotal(items, fee) } : {}),
      ...(moves ? { delivery_fee: fee, delivery_type: fulfillment, fulfillment_type: fulfillment, ...(hasFriday ? { for_friday: friday } : {}) } : {}),
      ...(v.payment_method ? { payment_method: v.payment_method } : {}),
      ...(v.customer_name ? { customer_name: v.customer_name } : {}),
      ...(v.delivery_address !== undefined ? { delivery_address: fulfillment === "delivery" ? v.delivery_address : null } : {}),
      ...(v.customer_phone ? { customer_phone: v.customer_phone } : {}),
      ...(v.greeting_note !== undefined ? { greeting_note: v.greeting_note || null } : {}),
      ...(v.notes !== undefined ? { notes: v.notes || null } : {}),
    });
    if (Object.keys(update).length === 0) return NextResponse.json({ order: normalizeOrder(before as Record<string, unknown>, new Map()) });
    const { data, error } = await admin.from("orders").update(update).eq("id", id).select(ORDER_COLUMNS).maybeSingle();
    if (error || !data) return serverError(error ?? new Error("no row"), "order edit update");
    if (itemsChanged || friday !== oldFriday) await settleAfterOrder(admin, currentBusinessWeek(settings), oldItems.map((i) => i.productId));
    return NextResponse.json({ order: normalizeOrder(data as unknown as Record<string, unknown>, new Map()) });
  } catch (e) {
    return serverError(e, "order edit");
  }
}
