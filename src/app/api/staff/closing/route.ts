import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { loadClosing, loadClosingPage, saveClosing } from "@/lib/staff/work/closing-server";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** The Friday closing page: per stall, dropped / sold / donated / gap and the cash. */
export async function GET() {
  const guard = await requireStaff("closing");
  if (!guard.ok) return guard.response;
  try {
    const { admin, settings, week } = await workContext();
    return NextResponse.json(await loadClosingPage(admin, settings, week));
  } catch (e) {
    console.error("staff/closing GET failed:", e);
    return jsonError("לא הצלחנו לטעון את סגירת שישי. נסו לרענן.", 500);
  }
}

const Body = z.object({
  stall_id: z.string().uuid(),
  donated: z.record(z.string().uuid(), z.number().int().min(0).max(1000)),
  cash_counted: z.number().min(0).max(1_000_000).nullable(),
  gap_note: z.string().trim().max(500).nullable(),
  /** The ops manager's fix of what the seller counted as left (saved as the stall's closing count). */
  left: z.record(z.string().uuid(), z.number().int().min(0).max(1000)).optional(),
});

/** "סגירת שישי" for one stall. A gap of 3 bouquets or more needs a short note. Saving again corrects it. */
export async function POST(req: Request) {
  const guard = await requireStaff("closing");
  if (!guard.ok) return guard.response;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const v = body.data;
  try {
    const { admin, settings, week } = await workContext();
    const page = await loadClosing(admin, settings, week);
    const res = await saveClosing(admin, page, v.stall_id, {
      donated: v.donated,
      cash_counted: v.cash_counted,
      gap_note: v.gap_note || null,
      employeeId: guard.session.employee.id,
    });
    if (!res.ok) return jsonError(res.error, res.status);
    if (v.left) {
      // Before migration 061 there is no table for it: the closing itself is saved anyway.
      await admin.from("stall_counts").upsert(
        {
          work_date: page.friday,
          stall_id: v.stall_id,
          kind: "close",
          counts: v.left,
          cash_counted: v.cash_counted,
          employee_id: guard.session.employee.id,
          created_at: new Date().toISOString(),
        },
        { onConflict: "work_date,stall_id,kind" },
      );
    }
    return NextResponse.json({ ok: true, totals: res.totals });
  } catch (e) {
    console.error("staff/closing POST failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}
