import { weekRoute } from "@/lib/staff/owner/week-route";
import { deleteWeekCompletely } from "@/lib/staff/owner/week-edit-parts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { weekStart: string } };

/** What "מחיקה לגמרי" would delete (counts only). */
export async function GET(req: Request, { params }: Ctx) {
  return weekRoute(req, params.weekStart, "week purge preview", null, () => deleteWeekCompletely(params.weekStart, true));
}

/** Deletes everything of the week. Cannot be undone. */
export async function DELETE(req: Request, { params }: Ctx) {
  return weekRoute(req, params.weekStart, "week purge", null, () => deleteWeekCompletely(params.weekStart, false));
}
