import { Preload } from "@/components/staff/Preload";
import { OpsWeekTasks } from "@/components/staff/ops2/OpsWeekTasks";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The ops manager's "מהלך השבוע": what to get ready before Friday. */
export default async function Page() {
  await requireStaffPage("stalls");
  return (
    <Preload data={await preload(["/api/staff/week-tasks"])}>
      <OpsWeekTasks />
    </Preload>
  );
}
