import { StallView } from "@/components/staff/work/StallView";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

export default async function StallPage() {
  const { employee } = await requireStaffPage("stall");
  const data = await preload(["/api/staff/stall"]);
  return (
    <Preload data={data}>
      <StallView meId={employee.id} />
    </Preload>
  );
}
