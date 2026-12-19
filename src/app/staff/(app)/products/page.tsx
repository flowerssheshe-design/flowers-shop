import { requireStaffPage } from "@/lib/staff/page-guard";
import { ProductsView } from "@/components/staff/owner/products/ProductsView";
import { BOUQUET_TABS, PageTabs } from "@/components/staff/ui/PageTabs";

export const dynamic = "force-dynamic";

/** "זרים › ניהול": the bouquets, prices, cost and supplier quantity (owner, 2026-12-20). */
export default async function ProductsPage() {
  await requireStaffPage("products");
  return <ProductsView tabs={<PageTabs tabs={BOUQUET_TABS} active="/staff/products" />} />;
}
