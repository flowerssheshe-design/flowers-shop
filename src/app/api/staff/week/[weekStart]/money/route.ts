import { weekRoute } from "@/lib/staff/owner/week-route";
import { loadWeekMoney } from "@/lib/staff/owner/week-edit-parts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The week's numbers, as on the money page. */
export async function GET(req: Request, props: { params: Promise<{ weekStart: string }> }) {
  const params = await props.params;
  return weekRoute(req, params.weekStart, "week money", null, async () => ({ week: await loadWeekMoney(params.weekStart) }));
}
