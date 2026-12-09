import { NextResponse } from "next/server";
import { isStallSaleOrder } from "@/lib/utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { hasRole } from "@/lib/staff/access";
import { getServerSettings } from "@/lib/settings-server";
import { resolveWeek } from "@/lib/staff/ops/week-range";
import { loadOrderSources } from "@/lib/staff/ops/order-source";
import { orderStats } from "@/lib/staff/ops/order-stats";
import { notConfigured, serverError } from "@/lib/staff/ops/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const DAYS = { month: 30, quarter: 90 } as const;

/** "סטטיסטיקה" on the owner's / ops manager's orders page: this week, 30 days or 90 days. */
export async function GET(req: Request) {
  const guard = await requireStaff("orders", (w) => hasRole(w, "owner") || hasRole(w, "ops_manager"));
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const period = new URL(req.url).searchParams.get("period");
  try {
    const from =
      period === "month" || period === "quarter"
        ? new Date(Date.now() - DAYS[period] * 86400000)
        : resolveWeek(null, await getServerSettings()).from;
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("orders")
      .select("status, total_amount, items, customer_name, customer_phone, payment_method, delivery_type, fulfillment_type, tracking_link_id, order_type, notes")
      .gte("created_at", from.toISOString())
      .neq("order_type", "stall")
      .limit(10000);
    if (error) return serverError(error, "orders stats");
    const rows = ((data ?? []) as Record<string, unknown>[]).filter(
      (r) => !isStallSaleOrder(r as { notes?: string | null; customer_name?: string | null }),
    );
    const source = await loadOrderSources(admin, rows);
    return NextResponse.json(orderStats(rows, source));
  } catch (e) {
    return serverError(e, "orders stats");
  }
}
