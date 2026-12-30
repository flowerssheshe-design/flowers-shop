import { requireStaffPage } from "@/lib/staff/page-guard";
import { PayrollView, type PayrollShow } from "@/components/staff/owner/payroll/PayrollView";

export const dynamic = "force-dynamic";

const SHOWS: PayrollShow[] = ["pay", "missing", "askers"];

/** ?show= opens it at what "השבוע" asked for: the pay to transfer (of ?week=), an empty place, or who wants to work. */
export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ show?: string; week?: string }> }) {
  await requireStaffPage("payroll");
  const { show, week } = await searchParams;
  return <PayrollView key={`${show}:${week}`} inMoney payWeek={week} show={SHOWS.find((x) => x === show)} />;
}
