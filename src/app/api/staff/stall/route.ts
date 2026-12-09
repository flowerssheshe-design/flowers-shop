import { NextResponse } from "next/server";
import { inOrderWeek, notAfterWeek } from "@/lib/staff/order-week";
import { requireStaff } from "@/lib/staff/guard";
import { isStallSaleOrder } from "@/lib/utils";
import { dayRange, weekOrdersRange } from "@/lib/staff/work/ranges";
import { summarizeSales } from "@/lib/staff/work/sales";
import { isStallManager } from "@/lib/staff/work/stall-access";
import { canSellNow, jsonError, stallAccess, workContext } from "@/lib/staff/work/server";
import { loadDrops, plannedByStall } from "@/lib/staff/work/closing-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Everything the stall screen needs for one stall, polled every ~20s:
 * stock, today's sales and summary, write-offs, equipment checklists,
 * pickup orders to hand over, and the Bit details.
 */
export async function GET(req: Request) {
  const guard = await requireStaff("stall");
  if (!guard.ok) return guard.response;
  const me = guard.session.employee;

  try {
    const { admin, settings, week, today } = await workContext();
    const { stalls, defaultId } = await stallAccess(admin, me, today, week);
    const requested = new URL(req.url).searchParams.get("stall_id");
    const stall = stalls.find((s) => s.id === requested) ?? stalls.find((s) => s.id === defaultId) ?? null;

    const base = {
      today,
      canChooseStall: isStallManager(me),
      // Sales open on Friday morning; before that the screen is for looking and preparing.
      canSell: canSellNow(),
      stalls: stalls.map((s) => ({ id: s.id, name: s.name, location: s.location ?? null })),
      // With a Bit group link the stall shows its QR (customers pay into the group).
      // The stall's own Bit number, else the website's (shown under the group QR as a backup).
      bit: {
        number: (settings.stall_bit_number || settings.bit_number || "").trim(),
        qr_url: settings.stall_bit_qr_url ?? "",
        group_url: settings.bit_group_url ?? "",
      },
    };
    if (!stall) return NextResponse.json({ ...base, stall: null });

    const day = dayRange(today);
    const weekRange = weekOrdersRange(week, settings);

    const [productsRes, stockRes, salesRes, writeoffsRes, equipRes, checklistRes, pickupRes] =
      await Promise.all([
        admin
          .from("products")
          .select("id, title, image_url, price_standard, sort_order")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        admin.from("stall_inventory").select("product_id, stock, initial_stock").eq("stall_id", stall.id),
        admin
          .from("orders")
          .select("id, created_at, items, total_amount, payment_method, status, sold_by")
          .eq("order_type", "stall")
          .eq("stall_id", stall.id)
          .gte("created_at", day.from)
          .lt("created_at", day.to)
          .order("created_at", { ascending: false }),
        admin
          .from("stall_writeoffs")
          .select("id, product_id, qty, reason, created_at")
          .eq("stall_id", stall.id)
          .eq("work_date", today)
          .order("created_at", { ascending: false }),
        admin
          .from("stall_equipment_items")
          .select("id, name")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        admin
          .from("stall_checklists")
          .select("kind, checked_item_ids, notes, created_at")
          .eq("stall_id", stall.id)
          .eq("work_date", today),
        inOrderWeek(
          admin,
          admin
          .from("orders")
          // "*" so it works before and after migration 043 (pickup_stall_id).
          .select("*")
          // Handed-over ones stay listed so a mistaken "נמסר" can be undone.
          .in("status", ["approved", "completed"])
          .eq("delivery_type", "pickup")
          .neq("order_type", "stall")
          .order("created_at", { ascending: true }),
        weekRange,
        week.weekStart,
      ),
      ]);

    // Today's new website orders whose bouquets come from this stall (pickup or
    // the courier takes them), paid or not: the "set it aside" popup. Before
    // migration 043 there is no stall on an order: nothing pops up.
    const freshRes = await admin
      .from("orders")
      .select("*")
      .eq("pickup_stall_id", stall.id)
      .in("status", ["pending_payment", "approved"])
      .neq("order_type", "stall")
      .gte("created_at", day.from)
      .lt("created_at", day.to)
      .order("created_at", { ascending: true });
    // The seller's own counts today (migration 061), what the driver dropped here,
    // and this stall's delivery orders (the courier takes them from here).
    // Also: the other stalls (to log "העברתי לדוכן אחר") and what this stall gave today.
    const [countsRes, drops, deliveryRes, allStallsRes, givenRes, plan] = await Promise.all([
      admin.from("stall_counts").select("kind, counts, cash_counted, created_at").eq("stall_id", stall.id).eq("work_date", today),
      loadDrops(admin, today).catch(() => ({}) as Awaited<ReturnType<typeof loadDrops>>),
      inOrderWeek(
        admin,
        admin
          .from("orders")
          .select("*")
          .eq("pickup_stall_id", stall.id)
          .in("status", ["approved", "completed"])
          .eq("delivery_type", "delivery")
          .neq("order_type", "stall")
          .order("created_at", { ascending: true }),
        weekRange,
        week.weekStart,
      ),
      admin.from("stalls").select("id, name").eq("is_active", true).order("sort_order", { ascending: true }),
      admin
        .from("stall_transfers")
        .select("id, to_stall_id, product_id, qty, created_at")
        .eq("from_stall_id", stall.id)
        .eq("work_date", today)
        .order("created_at", { ascending: true }),
      // What the driver is to drop here: the seller's opening count starts from it.
      plannedByStall(admin).catch(() => null),
    ]);
    const counts: Record<string, unknown> = { open: null, close: null };
    for (const c of countsRes.error ? [] : countsRes.data ?? []) counts[String(c.kind)] = c;
    const deliveryOrders = (deliveryRes.error ? [] : deliveryRes.data ?? [])
      .filter((o) => !isStallSaleOrder(o))
      .map((o) => ({
        id: o.id,
        created_at: o.created_at,
        customer_name: o.customer_name,
        customer_phone: o.customer_phone,
        items: o.items,
        total_amount: o.total_amount,
        payment_method: o.payment_method,
        notes: o.notes,
        greeting_note: o.greeting_note,
        status: o.status,
        with_courier: Boolean(o.courier_took_at) || o.status === "completed",
        delivered: o.status === "completed",
      }));

    const newOrders = freshRes.error
      ? []
      : (freshRes.data ?? [])
          .filter((o) => !isStallSaleOrder(o))
          .map((o) => ({
            id: String(o.id),
            created_at: o.created_at,
            customer_name: o.customer_name,
            items: o.items,
            delivery: (o.fulfillment_type ?? o.delivery_type) === "delivery",
            paid: o.status === "approved" && o.payment_method !== "cash",
          }));

    const firstError = [productsRes, stockRes, salesRes, writeoffsRes, equipRes, checklistRes, pickupRes].find(
      (r) => r.error,
    );
    if (firstError) {
      console.error("staff/stall GET:", firstError.error);
      return jsonError("לא הצלחנו לטעון את נתוני הדוכן. נסו לרענן.", 500);
    }

    const stockBy = new Map<string, { stock: number; initial_stock: number }>();
    for (const r of stockRes.data ?? []) {
      stockBy.set(String(r.product_id), { stock: Number(r.stock) || 0, initial_stock: Number(r.initial_stock) || 0 });
    }
    const products = (productsRes.data ?? []).map((p) => ({
      id: String(p.id),
      title: String(p.title),
      image_url: (p.image_url as string | null) ?? null,
      price_standard: Number(p.price_standard) || 0,
      stock: stockBy.get(String(p.id))?.stock ?? 0,
      initial_stock: stockBy.get(String(p.id))?.initial_stock ?? 0,
    }));
    const titleOf = new Map(products.map((p) => [p.id, p.title]));

    const sales = salesRes.data ?? [];
    const checklists = { open: null as unknown, close: null as unknown };
    for (const c of checklistRes.data ?? []) {
      if (c.kind === "open" || c.kind === "close") checklists[c.kind as "open" | "close"] = c;
    }

    return NextResponse.json({
      ...base,
      stall: { id: stall.id, name: stall.name, location: stall.location ?? null, is_open: Boolean(stall.is_open) },
      products,
      sales,
      summary: summarizeSales(sales),
      writeoffs: (writeoffsRes.data ?? []).map((w) => ({
        ...w,
        title: titleOf.get(String(w.product_id)) ?? "",
      })),
      equipment: equipRes.data ?? [],
      checklists,
      newOrders,
      counts,
      countsReady: !countsRes.error,
      otherStalls: (allStallsRes.data ?? []).filter((s) => s.id !== stall.id).map((s) => ({ id: String(s.id), name: String(s.name) })),
      // Before migration 055 there is no stall_transfers table: none.
      given: givenRes.error ? [] : givenRes.data ?? [],
      dropped: drops[stall.id]?.qty ?? null,
      planned: plan?.planned[stall.id] ?? null,
      deliveryOrders,
      // Orders picked up at this stall (older orders without a stall show at every stall).
      pickupOrders: (pickupRes.data ?? [])
        .filter((o) => !isStallSaleOrder(o))
        .filter((o) => !o.pickup_stall_id || o.pickup_stall_id === stall.id)
        .map((o) => ({
          id: o.id,
          created_at: o.created_at,
          customer_name: o.customer_name,
          customer_phone: o.customer_phone,
          items: o.items,
          total_amount: o.total_amount,
          payment_method: o.payment_method,
          notes: o.notes,
          greeting_note: o.greeting_note,
          order_type: o.order_type,
          status: o.status,
        }))
        // Waiting ones first.
        .sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed")),
    });
  } catch (e) {
    console.error("staff/stall GET failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
