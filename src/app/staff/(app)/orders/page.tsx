import { requireStaffPage } from "@/lib/staff/page-guard";
import { approvesOrders, hasRole } from "@/lib/staff/access";
import { OrdersDesk } from "@/components/staff/ops2/OrdersDesk";
import { ManagerOrders } from "@/components/staff/ops2/OrdersStats";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The order manager's "הזמנות". Owners and ops keep their full page plus a statistics tab (?as=orders: the list alone, "לעבוד כמו"; ?show=pending|refund: open at those). */
export default async function Page({ searchParams }: { searchParams: Promise<{ as?: string; show?: string }> }) {
  const { employee } = await requireStaffPage("orders");
  const manager = hasRole(employee, "owner") || hasRole(employee, "ops_manager");
  const { as, show } = await searchParams;
  const desk = !manager || as === "orders";
  // This week's orders (and the desk's requests) come with the page.
  const data = await preload(
    desk
      ? ["/api/staff/orders", "/api/staff/stock-requests", "/api/staff/orders/regulars"]
      : ["/api/staff/orders"],
  );
  // Approving is for the owners and the orders manager; the server checks it again.
  const canApprove = approvesOrders(employee);
  return <Preload data={data}>{desk ? <OrdersDesk canApprove={canApprove} /> : <ManagerOrders key={show ?? ""} me={employee} canApprove={canApprove} show={show === "pending" || show === "refund" ? show : undefined} />}</Preload>;
}
