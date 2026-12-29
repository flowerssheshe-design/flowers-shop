import { StaffPageHeader } from "@/components/staff/StaffShell";
import { MyAreaView } from "@/components/staff/work/MyAreaView";
import { LogoutButton } from "@/components/staff/LogoutButton";
import { StallPushToggle } from "@/components/staff/work/StallPushToggle";
import { canAccess, hasRole } from "@/lib/staff/access";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** "אזור אישי": every worker's own page. The owner can see how it looks to a worker with ?as=worker (made-up data). */
export default async function MyAreaPage({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const { employee } = await requireStaffPage("me");
  const owner = hasRole(employee, "owner");
  if (owner && (await searchParams).as === "worker") {
    return (
      <>
        <StaffPageHeader title="ככה עובד רואה" sub="דוגמה, שום דבר לא נשמר" refresh={false} />
        <MyAreaView demo />
      </>
    );
  }
  const data = await preload(owner ? ["/api/staff/me/summary"] : ["/api/staff/me/summary", "/api/staff/me/friday", "/api/staff/me/link"]);
  return (
    <Preload data={data}>
      <StaffPageHeader title={`שלום ${employee.full_name.trim().split(/\s+/)[0] ?? ""}`} />
      <MyAreaView />
      {(employee.work_types.includes("stall_seller") || canAccess(employee, "orders")) && (
        <div className="mt-4">
          {/* About orders: whoever approves them. A seller turns it on at the stall, and here only off. */}
          <StallPushToggle onlyOn={!canAccess(employee, "orders")} />
        </div>
      )}
      <LogoutButton />
    </Preload>
  );
}
