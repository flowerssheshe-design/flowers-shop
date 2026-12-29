import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/staff/page-guard";

export const dynamic = "force-dynamic";

/** The old scheduling page: who works is now set together with the pay, in "ניהול השבוע". */
export default async function Page() {
  await requireStaffPage("schedule");
  redirect("/staff/payroll");
}
