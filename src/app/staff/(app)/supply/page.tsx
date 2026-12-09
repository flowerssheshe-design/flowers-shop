import { SupplyView } from "@/components/staff/work/SupplyView";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

export default async function SupplyPage() {
  await requireStaffPage("supply");
  const data = await preload(["/api/staff/supply"]);
  return (
    <Preload data={data}>
      <SupplyView />
    </Preload>
  );
}
