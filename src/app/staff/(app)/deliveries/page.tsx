import { DeliveriesView } from "@/components/staff/work/DeliveriesView";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

export default async function DeliveriesPage() {
  await requireStaffPage("deliveries");
  const data = await preload(["/api/staff/deliveries"]);
  return (
    <Preload data={data}>
      <DeliveriesView />
    </Preload>
  );
}
