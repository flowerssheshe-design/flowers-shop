import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { canAccess, homeHref } from "@/lib/staff/access";
import { israelWeekday } from "@/lib/staff/week";
import { OwnerNow } from "@/components/staff/owner2/OwnerNow";
import { DashboardView } from "@/components/staff/owner/dashboard/DashboardView";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/**
 * The owner's "עכשיו". ?full=1 opens the full week dashboard (from "עוד").
 * ?friday=1 shows Friday's home on any day, to see what it looks like.
 */
export default async function StaffHomePage({ searchParams }: { searchParams: Promise<{ full?: string; friday?: string }> }) {
  const { employee } = await requireStaffPage();
  if (!canAccess(employee, "dashboard")) redirect(homeHref(employee));
  const params = await searchParams;
  if (params.full) return <DashboardView />;
  // Friday: the home is "שישי חי", the stalls live (owner, 2026-12-10); other days the week's tasks.
  // Each brings its own data.
  const day = params.friday ? 5 : israelWeekday();
  const friday = day === 5;
  const data = await preload(
    friday
      ? ["/api/staff/closing", "/api/staff/supply", "/api/staff/money?weeks=1", "/api/staff/schedule"]
      : ["/api/staff/supplier", "/api/staff/schedule", "/api/staff/schedule/pay", "/api/staff/orders"],
  );
  return (
    <Preload data={data}>
      <OwnerNow day={day} />
    </Preload>
  );
}
