import { requireStaffPage } from "@/lib/staff/page-guard";
import { BouquetStatsView } from "@/components/staff/owner2/BouquetStatsView";
import { BOUQUET_TABS, PageTabs } from "@/components/staff/ui/PageTabs";

export const dynamic = "force-dynamic";

/** "זרים › סטטיסטיקה" (owner, 2026-12-20): every bouquet over time, like the "דוכנים" page. */
export default async function BouquetStatsPage() {
  await requireStaffPage("products");
  return <BouquetStatsView tabs={<PageTabs tabs={BOUQUET_TABS} active="/staff/summary/bouquets" />} />;
}
