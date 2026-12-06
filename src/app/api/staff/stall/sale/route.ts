import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import {
  allocateTaken,
  buildStallOrderItems,
  computeSaleTotal,
  DUPLICATE_SALE_SECONDS,
  findDuplicateSale,
  qtyByProduct,
} from "@/lib/staff/work/sales";
import { runWithRollback, StepError, type Step } from "@/lib/staff/work/rollback";
import {
  checkStall,
  jsonError,
  NO_STALL_ACCESS,
  parseBody,
  SALES_CLOSED,
  canSellNow,
  generalTakeUpTo,
  stallAdjust,
  stallTakeUpTo,
  workContext,
} from "@/lib/staff/work/server";

type RecentSale = {
  id: string;
  created_at: string;
  items: { productId: string; qty: number; price: number }[] | null;
  payment_method: string | null;
  status: string | null;
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  stall_id: z.string().uuid(),
  payment_method: z.enum(["cash", "bit", "paybox"]),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        qty: z.number().int().min(1).max(500),
        unit_price: z.number().min(0).max(10000),
      }),
    )
    .min(1)
    .max(20),
});

/**
 * Records a stall sale and saves a completed 'stall' order with the actual
 * prices. Never refused for stock: it takes what the stall's list has (atomic,
 * never below zero) and the rest counts as sold beyond the list.
 * An identical sale from the same seller a few seconds earlier is a double tap:
 * the earlier one is returned instead of saving it twice.
 * If any step fails, everything already applied is undone.
 */
export async function POST(req: Request) {
  const guard = await requireStaff("stall");
  if (!guard.ok) return guard.response;
  const me = guard.session.employee;

  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const { stall_id, payment_method, items: lines } = body.data;

  try {
    const { admin, today, now } = await workContext();
    if (!canSellNow(now)) return jsonError(SALES_CLOSED, 409);
    const stall = await checkStall(admin, me, today, stall_id);
    if (!stall) return jsonError(NO_STALL_ACCESS, 403);

    const ids = Array.from(new Set(lines.map((l) => l.product_id)));
    const { data: products, error: prodErr } = await admin
      .from("products")
      .select("id, title, image_url")
      .in("id", ids)
      .eq("is_active", true);
    if (prodErr) return jsonError("לא הצלחנו לטעון את הזרים", 500);
    const productMap = new Map((products ?? []).map((p) => [String(p.id), { ...p, id: String(p.id), title: String(p.title) }]));
    const items = buildStallOrderItems(lines, productMap);
    if (!items) return jsonError("אחד הזרים לא נמצא. רעננו את הדף ונסו שוב.", 404);

    const total = computeSaleTotal(lines);
    let orderId: string | null = null;
    let order: unknown = null;

    // A double tap (or a retry after a slow network) sends the same sale twice:
    // the same seller, stall, method and flowers within a few seconds.
    const since = new Date(now.getTime() - DUPLICATE_SALE_SECONDS * 1000).toISOString();
    const { data: recent } = await admin
      .from("orders")
      .select("id, created_at, items, total_amount, payment_method, status, sold_by")
      .eq("order_type", "stall")
      .eq("stall_id", stall.id)
      .eq("sold_by", me.id)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5);
    const dup = findDuplicateSale((recent ?? []) as RecentSale[], payment_method, items, now);
    if (dup) return NextResponse.json({ order: dup, duplicate: true }, { status: 200 });

    // The stall never blocks a sale: take what the lists say is there, and
    // whatever is beyond that is recorded quietly as "beyond the list".
    const fromStall = new Map<string, number>();
    const fromGeneral = new Map<string, number>();
    const steps: Step[] = [];
    for (const [productId, qty] of Array.from(qtyByProduct(items).entries())) {
      steps.push({
        run: async () => {
          fromStall.set(productId, await stallTakeUpTo(admin, stall.id, productId, qty));
        },
        undo: async () => {
          const took = fromStall.get(productId) ?? 0;
          if (took > 0) await stallAdjust(admin, stall.id, productId, took);
        },
      });
      // The general stock includes what is at the stalls, so a stall sale comes off it too.
      steps.push({
        run: async () => {
          fromGeneral.set(productId, await generalTakeUpTo(admin, productId, qty));
        },
        undo: async () => {
          const took = fromGeneral.get(productId) ?? 0;
          if (took > 0) await admin.rpc("increment_inventory", { p_product_id: productId, p_qty: took });
        },
      });
    }
    steps.push({
      run: async () => {
        const { data, error } = await admin
          .from("orders")
          .insert({
            customer_name: "לקוח דוכן",
            customer_phone: "",
            delivery_address: null,
            items: allocateTaken(allocateTaken(items, fromStall, "from_stall"), fromGeneral, "from_general"),
            total_amount: total,
            delivery_type: "pickup",
            fulfillment_type: "pickup",
            delivery_fee: 0,
            is_member: false,
            notes: `מכירה בדוכן - ${stall.name}`,
            status: "completed",
            payment_method,
            order_type: "stall",
            stall_id: stall.id,
            sold_by: me.id,
            // Came off the stall's stock and the general stock, as far as they went
            // (each item says how much: from_stall / from_general).
            inventory_deducted: true,
          })
          .select("id, created_at, items, total_amount, payment_method, status, sold_by")
          .single();
        if (error || !data) throw new StepError("שמירת המכירה נכשלה. נסו שוב.", 500);
        orderId = String(data.id);
        order = data;
      },
      undo: async () => {
        if (orderId) await admin.from("orders").delete().eq("id", orderId);
      },
    });

    const result = await runWithRollback(steps);
    if (!result.ok) {
      if (result.error instanceof StepError) return jsonError(result.error.message, result.error.status);
      console.error("stall sale failed:", result.error);
      return jsonError("שמירת המכירה נכשלה. נסו שוב.", 500);
    }
    return NextResponse.json({ order }, { status: 201 });
  } catch (e) {
    console.error("staff/stall/sale failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
