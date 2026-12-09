import { requireStaffPage } from "@/lib/staff/page-guard";
import { hasRole } from "@/lib/staff/access";
import { TasksView } from "@/components/staff/ops/TasksView";
import { OpsWeek } from "@/components/staff/ops2/OpsWeek";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The ops manager's "השבוע". The owner sees the old task list, or this one with ?as=ops ("לעבוד כמו"). */
export default async function Page({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const { employee } = await requireStaffPage("tasks");
  const owner = hasRole(employee, "owner");
  if (!owner || (await searchParams).as === "ops") {
    // The week's data comes with the page (no fetch after it opens).
    const data = await preload(["/api/staff/schedule", "/api/staff/schedule/pay", "/api/staff/inventory/split"]);
    return (
      <Preload data={data}>
        <OpsWeek />
      </Preload>
    );
  }
  // The owner's task list and the employees' requests come with the page too.
  const data = await preload(["/api/staff/tasks", "/api/staff/requests"]);
  return (
    <Preload data={data}>
      <TasksView me={employee} />
    </Preload>
  );
}
