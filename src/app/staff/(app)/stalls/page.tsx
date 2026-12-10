import { requireStaffPage } from "@/lib/staff/page-guard";
import { hasRole } from "@/lib/staff/access";
import { StallsView } from "@/components/staff/ops/StallsView";
import { OpsField } from "@/components/staff/ops2/OpsField";
import { Preload } from "@/components/staff/Preload";
import { PageTabs, STALL_TABS } from "@/components/staff/ui/PageTabs";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The ops manager's "שישי בשטח". The owner gets "דוכנים › ניהול", or this one with ?as=ops. */
export default async function Page({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const { employee } = await requireStaffPage("stalls");
  if (!hasRole(employee, "owner") || (await searchParams).as === "ops") {
    const data = await preload(["/api/staff/closing", "/api/staff/supply"]);
    return (
      <Preload data={data}>
        <OpsField />
      </Preload>
    );
  }
  // "דוכנים › ניהול": only the stalls list (owner, 2026-12-10).
  const data = await preload(["/api/staff/stalls"]);
  return (
    <Preload data={data}>
      <StallsView me={employee} tabs={<PageTabs tabs={STALL_TABS} active="/staff/stalls" />} />
    </Preload>
  );
}
