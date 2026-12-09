import { requireStaffPage } from "@/lib/staff/page-guard";
import { hasRole } from "@/lib/staff/access";
import { TeamView } from "@/components/staff/ops/TeamView";
import { OpsTeam } from "@/components/staff/ops2/OpsTeam";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The ops manager's "צוות" (no pay, no settings). The owner keeps the full team page, or this one with ?as=ops. */
export default async function Page({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const { employee } = await requireStaffPage("team");
  if (!hasRole(employee, "owner") || (await searchParams).as === "ops") {
    const data = await preload(["/api/staff/team"]);
    return (
      <Preload data={data}>
        <OpsTeam meId={employee.id} />
      </Preload>
    );
  }
  return <TeamView me={employee} />;
}
