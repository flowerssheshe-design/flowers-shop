import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { canAccess, homeHref } from "@/lib/staff/access";
import { israelWeekday } from "@/lib/staff/week";
import { OwnerNow } from "@/components/staff/owner2/OwnerNow";
import { DashboardView } from "@/components/staff/owner/dashboard/DashboardView";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The owner's "עכשיו". ?full=1 opens the full week dashboard (from "עוד"). */
export default async function StaffHomePage({ searchParams }: { searchParams: Promise<{ full?: string }> }) {
  const { employee } = await requireStaffPage();
  if (!canAccess(employee, "dashboard")) redirect(homeHref(employee));
  if ((await searchParams).full) return <DashboardView />;
  // Friday shows the stalls live, the other days the week's tasks: each brings its own data.
  const day = israelWeekday();
  const data = await preload(
    day === 5
      ? ["/api/staff/closing", "/api/staff/supply", "/api/staff/money?weeks=1", "/api/staff/schedule"]
      : ["/api/staff/supplier", "/api/staff/schedule", "/api/staff/schedule/pay", "/api/staff/orders"],
  );
  return (
    <Preload data={data}>
      <OwnerNow day={day} />
    </Preload>
  );
}
