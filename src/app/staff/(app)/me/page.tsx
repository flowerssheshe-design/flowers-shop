import { StaffPageHeader } from "@/components/staff/StaffShell";
import { MyAreaView } from "@/components/staff/work/MyAreaView";
import { LogoutButton } from "@/components/staff/LogoutButton";
import { StallPushToggle } from "@/components/staff/work/StallPushToggle";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { W } from "@/lib/staff/work/labels";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

export default async function MyAreaPage() {
  const { employee } = await requireStaffPage("me");
  const data = await preload(["/api/staff/me/summary"]);
  return (
    <Preload data={data}>
      <StaffPageHeader title={W.myArea} description={`שלום ${employee.full_name}. ${W.myAreaDesc}`} />
      <MyAreaView />
      {employee.work_types.includes("stall_seller") && (
        <div className="mt-4">
          <StallPushToggle />
        </div>
      )}
      <LogoutButton />
    </Preload>
  );
}
