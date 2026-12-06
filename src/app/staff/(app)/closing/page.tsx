import { StaffPageHeader } from "@/components/staff/StaffShell";
import { ClosingView } from "@/components/staff/work/ClosingView";
import { requireStaffPage } from "@/lib/staff/page-guard";

export const dynamic = "force-dynamic";

export default async function ClosingPage() {
  await requireStaffPage("closing");
  return (
    <>
      <StaffPageHeader
        refresh={false}
        title="סגירת שישי"
        description="לכל דוכן: הורד, נמכר, נתרם ופער, ומזומן שנספר מול הצפוי. הכל ממולא מראש, רק מתקנים."
      />
      <ClosingView />
    </>
  );
}
