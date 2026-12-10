import { requireStaffPage } from "@/lib/staff/page-guard";
import { StallStatsView } from "@/components/staff/owner2/StallStatsView";
import { PageTabs, STALL_TABS } from "@/components/staff/ui/PageTabs";

export const dynamic = "force-dynamic";

/** The owner's "דוכנים" (docs/stock-plan.md §5.8): every stall over time, sorted the way the owner picks. */
export default async function StallStatsPage() {
  await requireStaffPage("summary");
  return <StallStatsView tabs={<PageTabs tabs={STALL_TABS} active="/staff/summary/stalls" />} />;
}
