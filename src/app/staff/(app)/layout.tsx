import { StaffShell } from "@/components/staff/StaffShell";
import { homeHref } from "@/lib/staff/access";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { tabsFor } from "@/lib/staff/shell";
import { isAtStall, loadCallTargets } from "@/lib/staff/shell-server";

export const dynamic = "force-dynamic";

export default async function StaffAppLayout({ children }: { children: React.ReactNode }) {
  const { employee } = await requireStaffPage();
  const [calls, atStall] = await Promise.all([loadCallTargets(employee), isAtStall(employee.id)]);
  return (
    <StaffShell employee={employee} tabs={tabsFor(employee, atStall)} home={homeHref(employee)} calls={calls}>
      {children}
    </StaffShell>
  );
}
