import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { ensureBusinessWeek } from "@/lib/staff/owner/data";
import { canDecideDistribution } from "@/lib/staff/work/distribution";
import { missing061, NEED_061 } from "@/lib/staff/work/m061";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({ paid: z.number().min(0).max(1_000_000).nullable() });

/** What was paid to the supplier this week, written by whoever picked the bouquets up. The owner sees it by the supplier's week. */
export async function PATCH(req: Request) {
  // Folding opens this page too: the money is only for who drives, and the managers.
  const guard = await requireStaff(["supply", "stalls"], (e) => canDecideDistribution(e) || e.work_types.includes("supply_runner"));
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const paid = body.data.paid === null ? null : Math.round(body.data.paid * 100) / 100;
  try {
    const { admin, week } = await workContext();
    await ensureBusinessWeek(admin, week.weekStart, week.supplierOrderAt);
    const { error } = await admin.from("business_weeks").update({ supplier_paid: paid }).eq("week_start", week.weekStart);
    if (error) {
      if (missing061(error)) return jsonError(NEED_061, 409);
      throw new Error(error.message);
    }
    return NextResponse.json({ ok: true, paid });
  } catch (e) {
    console.error("staff/supply/paid failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}
