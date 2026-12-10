import { requireStaffPage } from "@/lib/staff/page-guard";
import { MoneyView } from "@/components/staff/owner/MoneyView";
import { OwnerMoney } from "@/components/staff/owner2/OwnerMoney";
import { Preload } from "@/components/staff/Preload";
import { PageTabs, MONEY_TABS } from "@/components/staff/ui/PageTabs";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** "כסף": one week at a time; ?full=1 opens the full money page (month, since the start, best sellers). */
export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ full?: string }> }) {
  await requireStaffPage("money");
  if ((await searchParams).full) return <MoneyView />;
  const data = await preload(["/api/staff/money?weeks=12"]);
  return (
    <Preload data={data}>
      <OwnerMoney tabs={<PageTabs tabs={MONEY_TABS} active="/staff/money" />} />
    </Preload>
  );
}
