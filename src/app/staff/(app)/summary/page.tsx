import { redirect } from "next/navigation";

/** The week's summary is a part of "השבוע" (owner, 2026-12-30); old links still work. */
export default function SummaryPage() {
  redirect("/staff");
}
