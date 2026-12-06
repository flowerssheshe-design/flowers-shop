import { StaffPageHeader } from "@/components/staff/StaffShell";
import { WeekSummaryView } from "@/components/staff/owner/WeekSummaryView";
import { requireStaffPage } from "@/lib/staff/page-guard";

export const dynamic = "force-dynamic";

export default async function SummaryPage() {
  await requireStaffPage("summary");
  return (
    <>
      <StaffPageHeader
        refresh={false}
        title="סיכום שבוע"
        description="קודם מה שחשוב לדעת, אחר כך המספרים. החלקים נפתחים בלחיצה, ומופיעים רק כשיש בהם משהו."
      />
      <WeekSummaryView />
    </>
  );
}
