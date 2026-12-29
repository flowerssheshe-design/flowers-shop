import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { orderLinkExpired, readOrderLinkToken } from "@/lib/order-link";
import type { Order } from "@/types";

export type PickupPlace = { name: string; location: string | null };
export type OrderView = { order: Order; pickup: PickupPlace | null };

/** The order a customer's link opens, with only what the customer may see. null = no such order (or too old). */
export async function loadOrderView(token: string): Promise<OrderView | null> {
  const id = readOrderLinkToken(token);
  if (!id || !SUPABASE_CONFIGURED) return null;
  const admin = createAdminClient();
  // "*": for_friday and pickup_stall_id come from later migrations.
  const { data, error } = await admin.from("orders").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || orderLinkExpired(String(data.created_at))) return null;

  const type = (data.fulfillment_type ?? data.delivery_type) === "delivery" ? "delivery" : "pickup";
  let pickup: PickupPlace | null = null;
  // On a delivery the stall is only where the courier takes the bouquets from.
  if (type === "pickup" && data.pickup_stall_id) {
    const { data: stall } = await admin.from("stalls").select("name, location").eq("id", data.pickup_stall_id).maybeSingle();
    if (stall) pickup = { name: String(stall.name), location: (stall.location as string | null) ?? null };
  }
  const items = (Array.isArray(data.items) ? data.items : []) as Order["items"];
  return {
    pickup,
    order: {
      id,
      customer_name: String(data.customer_name ?? ""),
      customer_phone: String(data.customer_phone ?? ""),
      delivery_address: data.delivery_address ?? null,
      items: items.map((i) => ({ productId: i.productId, title: i.title, qty: i.qty, price: i.price })) as Order["items"],
      total_amount: Number(data.total_amount) || 0,
      delivery_type: type,
      delivery_fee: Number(data.delivery_fee) || 0,
      is_member: false,
      notes: data.notes ?? null,
      status: data.status,
      user_id: null,
      created_at: String(data.created_at),
      payment_method: data.payment_method ?? undefined,
      greeting_note: data.greeting_note ?? null,
      for_friday: data.for_friday ?? null,
    },
  };
}
