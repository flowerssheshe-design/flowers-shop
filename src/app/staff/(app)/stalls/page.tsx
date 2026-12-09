import { requireStaffPage } from "@/lib/staff/page-guard";
import { hasRole } from "@/lib/staff/access";
import { StallsView } from "@/components/staff/ops/StallsView";
import { OpsField } from "@/components/staff/ops2/OpsField";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** The ops manager's "שישי בשטח". The owner keeps stall management, or this one with ?as=ops. */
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
  // Stall management's panels load together with the page; the budget needs the week from the schedule.
  const [data, withPay] = await Promise.all([
    preload(["/api/staff/stalls", "/api/staff/supply", "/api/staff/inventory/split"]),
    preload(["/api/staff/schedule"]).then(async (d) => {
      const week = (d["/api/staff/schedule"] as { weekStart?: string } | undefined)?.weekStart;
      return week ? { ...d, ...(await preload([`/api/staff/schedule/pay?week=${week}`])) } : d;
    }),
  ]);
  return (
    <Preload data={{ ...data, ...withPay }}>
      <StallsView me={employee} />
    </Preload>
  );
}
