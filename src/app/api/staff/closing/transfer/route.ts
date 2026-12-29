import { requireStaff } from "@/lib/staff/guard";
import { jsonError } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * No moves between stalls during Friday any more (owner, 2026-12-28): the
 * split is set in the morning. Moves from earlier Fridays are still counted.
 * Answers pages that are still open from before.
 */
export async function POST() {
  const guard = await requireStaff("closing");
  if (!guard.ok) return guard.response;
  return jsonError("כבר לא רושמים העברות בין דוכנים. שינוי בחלוקה עושה מנהל התפעול. רעננו את הדף.", 410);
}
