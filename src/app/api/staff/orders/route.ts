import { NextResponse } from "next/server";
import { isStallSaleOrder } from "@/lib/utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { resolveWeek } from "@/lib/staff/ops/week-range";
import { ORDER_COLUMNS, normalizeOrder, summarizeOrders } from "@/lib/staff/ops/orders";
import { notConfigured, serverError } from "@/lib/staff/ops/http";
import { loadOrderSources } from "@/lib/staff/ops/order-source";
import { SITE_URL } from "@/lib/constants";
import { orderLinkToken } from "@/lib/order-link";
import { optedOutPhones } from "@/lib/staff/marketing/opt-out";
import { toIntlPhone } from "@/lib/staff/marketing/segments";
import { fridayOfWeek, inOrderWeek, ordersHaveFriday } from "@/lib/staff/order-week";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Orders of one business week (default: the current one) with a summary. */
export async function GET(req: Request) {
  const guard = await requireStaff("orders");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;

  try {
    const settings = await getServerSettings();
    const week = resolveWeek(new URL(req.url).searchParams.get("week"), settings);
    const admin = createAdminClient();
    const hasFriday = await ordersHaveFriday(admin);
    // The week's orders, the later-Friday orders and the stalls go out together.
    const [{ data, error }, later, { data: stallRows }] = await Promise.all([
      inOrderWeek(
        admin,
        admin.from("orders").select(ORDER_COLUMNS).order("created_at", { ascending: false }).limit(2000),
        week,
        week.weekStart,
      ),
      // Orders for a later Friday (paid now, checked now): shown apart in the current week.
      week.isCurrentWeek && hasFriday
        ? admin
            .from("orders")
            .select(ORDER_COLUMNS)
            .gt("for_friday", fridayOfWeek(week.weekStart))
            .neq("status", "cancelled")
            .order("for_friday", { ascending: true })
            .order("created_at", { ascending: true })
            .limit(500)
        : null,
      // For moving an order to another stall ("*": the point flags exist only after migrations 043 / 045).
      admin.from("stalls").select("*").eq("is_active", true).order("sort_order"),
    ]);
    if (error) return serverError(error, "orders GET");

    let upcomingRows: Record<string, unknown>[] = [];
    if (later?.error) console.error("orders GET upcoming:", later.error);
    else if (later) upcomingRows = (later.data ?? []) as unknown as Record<string, unknown>[];

    // Stall sales are not customer orders: they show on the stall screen and in the money pages.
    const rows = ((data ?? []) as unknown as Record<string, unknown>[]).filter(
      (r) => !(r.order_type === "stall" || isStallSaleOrder(r as { notes?: string | null; customer_name?: string | null })),
    );
    const approverIds = Array.from(new Set([...rows, ...upcomingRows].map((r) => r.approved_by).filter(Boolean).map(String)));
    const names = new Map<string, string>();
    const [, source, mine, off] = await Promise.all([
      approverIds.length
        ? admin
            .from("employees")
            .select("id, full_name")
            .in("id", approverIds)
            .then(({ data: emps }) => {
              for (const e of emps ?? []) names.set(String(e.id), String(e.full_name));
            })
        : null,
      loadOrderSources(admin, [...rows, ...upcomingRows]),
      // The order manager's own link, shown on their orders screen.
      admin.from("tracking_links").select("slug").eq("employee_id", guard.session.employee.id).limit(1),
      // Unknown = treat everyone as opted out: no invite goes out by mistake, and the orders still show.
      optedOutPhones(admin, [...rows, ...upcomingRows].map((r) => String(r.customer_phone ?? ""))).catch((e) => {
        console.error("orders GET opt-out:", e);
        return null;
      }),
    ]);
    const view = (r: Record<string, unknown>) => {
      const o = normalizeOrder(r, names, source);
      const token = o.status === "pending_payment" ? orderLinkToken(o.id) : null;
      return {
        ...o,
        link: token ? `${SITE_URL.replace(/\/$/, "")}/order/${token}` : null,
        no_messages: off ? off.has(toIntlPhone(o.customer_phone) ?? "") : true,
      };
    };
    const orders = rows.map(view);
    const stalls = ((stallRows ?? []) as Record<string, unknown>[]).map((s) => ({
      id: String(s.id),
      name: String(s.name),
      is_pickup_point: s.is_pickup_point === true,
      is_delivery_point: s.is_delivery_point === true,
    }));
    return NextResponse.json({
      stalls,
      weekStart: week.weekStart,
      weekEnd: week.weekEnd,
      isCurrentWeek: week.isCurrentWeek,
      orders,
      upcoming: upcomingRows.map(view),
      summary: summarizeOrders(orders),
      myLink: mine.error ? null : ((mine.data ?? [])[0]?.slug as string | undefined) ?? null,
    });
  } catch (e) {
    return serverError(e, "orders GET");
  }
}
