import { notFound } from "next/navigation";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { WeekEditView } from "@/components/staff/owner/week-edit/WeekEditView";

export const dynamic = "force-dynamic";

/** Editing one past week: pay, orders and sales, supplier, expenses, shifts and budget. */
export default async function WeekEditPage(props: { params: Promise<{ weekStart: string }> }) {
  const params = await props.params;
  await requireStaffPage("money");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.weekStart)) notFound();
  return <WeekEditView weekStart={params.weekStart} />;
}
