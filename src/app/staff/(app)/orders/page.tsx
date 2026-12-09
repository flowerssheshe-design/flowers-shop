import { requireStaffPage } from "@/lib/staff/page-guard";
import { hasRole } from "@/lib/staff/access";
import { OrdersView } from "@/components/staff/ops/OrdersView";
import { OrdersDesk } from "@/components/staff/ops2/OrdersDesk";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The order manager's "הזמנות". Owners and ops keep the full page, or this one with ?as=orders ("לעבוד כמו"). */
export default async function Page({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const { employee } = await requireStaffPage("orders");
  const manager = hasRole(employee, "owner") || hasRole(employee, "ops_manager");
  const desk = !manager || (await searchParams).as === "orders";
  // This week's orders (and the desk's requests) come with the page.
  const data = await preload(desk ? ["/api/staff/orders", "/api/staff/stock-requests"] : ["/api/staff/orders"]);
  return <Preload data={data}>{desk ? <OrdersDesk /> : <OrdersView me={employee} />}</Preload>;
}
