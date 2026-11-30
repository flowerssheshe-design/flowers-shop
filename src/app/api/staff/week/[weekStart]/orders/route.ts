import { weekRoute } from "@/lib/staff/owner/week-route";
import { SaleSchema, addWeekSale, listWeekOrders } from "@/lib/staff/owner/week-edit-parts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every order and stall sale of the week. */
export async function GET(req: Request, props: { params: Promise<{ weekStart: string }> }) {
  const params = await props.params;
  return weekRoute(req, params.weekStart, "week orders", null, () => listWeekOrders(params.weekStart));
}

/** Adds a sale that was never written down (income only, no stock). */
export async function POST(req: Request, props: { params: Promise<{ weekStart: string }> }) {
  const params = await props.params;
  return weekRoute(req, params.weekStart, "week sale", SaleSchema, (v) => addWeekSale(params.weekStart, v));
}
