import { cleanPhone } from "@/lib/customer-phone";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { returnOrderStock } from "@/lib/staff/ops/stall-split-server";
import type { CartItem } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// Customers may only cancel; payment approval and completion are staff actions.
const PatchSchema = z.object({
  status: z.literal("cancelled").optional(),
  customer_name: z.string().min(2).max(100).optional(),
  customer_phone: z.string().max(40).transform((v, ctx) => cleanPhone(v) ?? (ctx.addIssue({ code: "custom", message: "מספר הטלפון לא תקין" }), z.NEVER)).optional(),
  delivery_address: z.string().max(300).nullish(),
  notes: z.string().max(500).nullish(),
});

const EDITABLE_STATUSES: string[] = ["pending_payment", "approved"];
// Same rule as the profile screen: once approved (paid, or cash pickup) the
// customer calls the shop instead of cancelling online.
const CANCELLABLE_STATUS = "pending_payment";
const CANCEL_APPROVED_MESSAGE = "ההזמנה כבר אושרה. לביטול יש להתקשר לחנות.";

/** Returns the order's bouquets to stock, after the order was cancelled. */
async function restoreIfDeducted(order: {
  items?: unknown;
  inventory_deducted?: boolean | null;
  pickup_stall_id?: string | null;
  stall_stock_deducted?: boolean | null;
}) {
  const items = (order.items ?? []) as CartItem[];
  if (order.inventory_deducted !== true || items.length === 0) return;
  try {
    await restoreStockForOrder(items, order);
  } catch (e) {
    console.error("customer cancel: stock return failed", e);
  }
}

async function restoreStockForOrder(
  items: { productId: string; qty: number }[],
  order: { pickup_stall_id?: string | null; stall_stock_deducted?: boolean | null },
) {
  await returnOrderStock(createAdminClient(), items ?? [], {
    pickupStallId: order.pickup_stall_id ?? null,
    stallDeducted: order.stall_stock_deducted === true,
  });
}

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!SUPABASE_CONFIGURED) {
    return NextResponse.json(
      { error: "המערכת אינה מוגדרת" },
      { status: 503 },
    );
  }
  const { id } = await ctx.params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { error: "יש להתחבר תחילה" },
      { status: 401 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "נתונים לא תקינים" }, { status: 400 });
  }

  try {
    const { data: existing, error: fetchErr } = await supabase
      .from("orders")
      .select("*")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { error: "הזמנה לא נמצאה או שאינך בעל ההזמנה" },
        { status: 404 },
      );
    }

    if (!EDITABLE_STATUSES.includes(existing.status)) {
      return NextResponse.json(
        { error: "לא ניתן לשנות הזמנה זו" },
        { status: 403 },
      );
    }

    const isCancelling = parsed.data.status === "cancelled";
    if (isCancelling && existing.status !== CANCELLABLE_STATUS) {
      return NextResponse.json({ error: CANCEL_APPROVED_MESSAGE }, { status: 403 });
    }

    const updatePayload: Record<string, unknown> = { ...parsed.data };
    if (isCancelling) updatePayload.inventory_deducted = false;

    // Writes go through the service role: customers have no UPDATE policy on
    // orders, so ownership is enforced by the user_id filter here. The status
    // filter makes the change conditional, so two cancels at once update (and
    // return stock) only once.
    const { data, error } = await createAdminClient()
      .from("orders")
      .update(updatePayload)
      .eq("id", id)
      .eq("user_id", user.id)
      .eq("status", existing.status)
      .select("*")
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { error: "ההזמנה השתנתה בינתיים. רעננו את הדף ונסו שוב." },
        { status: 409 },
      );
    }

    if (isCancelling) await restoreIfDeducted(existing);

    return NextResponse.json({ order: data });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "שגיאת שרת" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!SUPABASE_CONFIGURED) {
    return NextResponse.json(
      { error: "המערכת אינה מוגדרת" },
      { status: 503 },
    );
  }
  const { id } = await ctx.params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { error: "יש להתחבר קודם" },
      { status: 401 },
    );
  }

  try {
    const { data: existing, error: fetchErr } = await supabase
      .from("orders")
      .select("*")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { error: "הזמנה לא נמצאה או שאינך בעל ההזמנה" },
        { status: 404 },
      );
    }

    if (existing.status !== CANCELLABLE_STATUS) {
      return NextResponse.json({ error: CANCEL_APPROVED_MESSAGE }, { status: 403 });
    }

    const { data, error } = await createAdminClient()
      .from("orders")
      .update({ status: "cancelled", inventory_deducted: false })
      .eq("id", id)
      .eq("user_id", user.id)
      .eq("status", CANCELLABLE_STATUS)
      .select("id")
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: "ביטול ההזמנה נכשל" },
        { status: 500 },
      );
    }
    if (!data) {
      return NextResponse.json({ error: "ההזמנה כבר בוטלה או אושרה" }, { status: 409 });
    }

    await restoreIfDeducted(existing);

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "שגיאת שרת" }, { status: 500 });
  }
}
