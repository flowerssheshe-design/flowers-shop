import { weekRoute } from "@/lib/staff/owner/week-route";
import { BudgetEditSchema, loadWeekBudget, saveWeekBudget } from "@/lib/staff/owner/week-edit-parts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ weekStart: string }> };

export async function GET(req: Request, props: Ctx) {
  const params = await props.params;
  return weekRoute(req, params.weekStart, "week budget", null, () => loadWeekBudget(params.weekStart));
}

/** The budget and its whole split. */
export async function PUT(req: Request, props: Ctx) {
  const params = await props.params;
  return weekRoute(req, params.weekStart, "week budget PUT", BudgetEditSchema, (v, s) => saveWeekBudget(params.weekStart, v, s.employee.id));
}
