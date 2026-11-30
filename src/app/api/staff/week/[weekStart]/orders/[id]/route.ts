import { weekRoute } from "@/lib/staff/owner/week-route";
import { OrderEditSchema, deleteWeekOrder, editWeekOrder } from "@/lib/staff/owner/week-edit-parts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ weekStart: string; id: string }> };

/** Amount, payment method, cancel / count again (never touches the stock). */
export async function PATCH(req: Request, props: Ctx) {
  const params = await props.params;
  return weekRoute(req, params.weekStart, "week order PATCH", OrderEditSchema, (v) => editWeekOrder(params.weekStart, params.id, v));
}

export async function DELETE(req: Request, props: Ctx) {
  const params = await props.params;
  return weekRoute(req, params.weekStart, "week order DELETE", null, () => deleteWeekOrder(params.weekStart, params.id));
}
