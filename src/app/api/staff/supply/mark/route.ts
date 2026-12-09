import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { addDays } from "@/lib/staff/week";
import { missing061, NEED_061 } from "@/lib/staff/work/m061";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  kind: z.enum(["collected", "supplier_checked"]),
  stall_id: z.string().uuid().nullable().optional(),
  undo: z.boolean().optional(),
});

/** The driver's "סיימתי לבדוק" (at the supplier) and "אספתי" (end of the day, per stall). */
export async function POST(req: Request) {
  const guard = await requireStaff(["supply", "stalls"]);
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;
  if (v.kind === "collected" && !v.stall_id) return jsonError("חסר דוכן", 400);
  try {
    const { admin, week } = await workContext();
    const friday = addDays(week.weekStart, 5);
    const stallId = v.kind === "collected" ? v.stall_id! : null;
    let del = admin.from("stall_day_marks").delete().eq("work_date", friday).eq("kind", v.kind);
    del = stallId ? del.eq("stall_id", stallId) : del.is("stall_id", null);
    const cleared = await del;
    if (cleared.error) return missing061(cleared.error) ? jsonError(NEED_061, 409) : jsonError("השמירה נכשלה", 500);
    if (!v.undo) {
      const { error } = await admin
        .from("stall_day_marks")
        .insert({ work_date: friday, stall_id: stallId, kind: v.kind, employee_id: guard.session.employee.id });
      if (error) return missing061(error) ? jsonError(NEED_061, 409) : jsonError("השמירה נכשלה", 500);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("staff/supply/mark failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
