import Link from "next/link";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { ScheduleView } from "@/components/staff/ops/ScheduleView";
import { FridaySchedule } from "@/components/staff/ops2/OpsWeek";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** "שיבוץ": the ops manager's Friday scheduling for everyone. ?full=1 keeps the old week table. */
export default async function Page({ searchParams }: { searchParams: Promise<{ full?: string }> }) {
  const { employee } = await requireStaffPage("schedule");
  if ((await searchParams).full) return <ScheduleView me={employee} />;
  // The week and its pay budget come with the page.
  const data = await preload(["/api/staff/schedule", "/api/staff/schedule/pay"]);
  return (
    <Preload data={data}>
      <FridaySchedule
        footer={
          <Link href="/staff/schedule?full=1" className="mt-4 inline-block min-h-11 py-2 text-sm text-muted-foreground underline underline-offset-2">
            כל השבוע בטבלה
          </Link>
        }
      />
    </Preload>
  );
}
