import { StaffPageHeader } from "@/components/staff/StaffShell";
import { GuideView } from "@/components/staff/GuideView";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { guideFor } from "@/lib/staff/guide";

export const dynamic = "force-dynamic";

export default async function GuidePage() {
  const { employee } = await requireStaffPage("guide");
  return (
    <>
      <StaffPageHeader title="מדריך" refresh={false} />
      <GuideView jobs={guideFor(employee)} />
    </>
  );
}
