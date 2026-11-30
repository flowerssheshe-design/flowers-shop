import { weekRoute } from "@/lib/staff/owner/week-route";
import { recomputeWeekPay } from "@/lib/staff/owner/week-edit-parts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "חשב שכר מחדש מהסידור" for a closed week. */
export async function POST(req: Request, { params }: { params: { weekStart: string } }) {
  return weekRoute(req, params.weekStart, "week recompute", null, () => recomputeWeekPay(params.weekStart));
}
