import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { canAccess, homeHref } from "@/lib/staff/access";
import { addDays, currentBusinessWeek, israelDate } from "@/lib/staff/week";
import { getServerSettings } from "@/lib/settings-server";
import { weekPhase } from "@/lib/staff/owner/week-now";
import { OwnerWeek } from "@/components/staff/owner2/week/OwnerWeek";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The owner's "השבוע". ?friday=1 shows it as on Friday on any day. */
export default async function StaffHomePage({ searchParams }: { searchParams: Promise<{ friday?: string }> }) {
  const { employee } = await requireStaffPage();
  if (!canAccess(employee, "dashboard")) redirect(homeHref(employee));
  const [params, settings] = await Promise.all([searchParams, getServerSettings()]);
  const week = currentBusinessWeek(settings).weekStart;
  const today = params.friday ? addDays(week, 5) : israelDate();
  const phase = weekPhase(week, today);
  const data = await preload([
    "/api/staff/orders",
    `/api/staff/payroll/week?week=${week}`,
    `/api/staff/work-requests?friday=${addDays(week, 5)}`,
    ...(phase === "before"
      ? ["/api/staff/supplier", "/api/staff/inventory/split"]
      : phase === "friday"
        ? ["/api/staff/closing", "/api/staff/supply", "/api/staff/money?weeks=1"]
        : []),
  ]);
  return (
    <Preload data={data}>
      <OwnerWeek week={week} today={today} />
    </Preload>
  );
}
