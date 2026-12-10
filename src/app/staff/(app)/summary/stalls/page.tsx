import { requireStaffPage } from "@/lib/staff/page-guard";
import { StallStatsView } from "@/components/staff/owner2/StallStatsView";

export const dynamic = "force-dynamic";

/** The owner's "דוכנים" (docs/stock-plan.md §5.8): every stall over time, sorted the way the owner picks. */
export default async function StallStatsPage() {
  await requireStaffPage("summary");
  return <StallStatsView />;
}
