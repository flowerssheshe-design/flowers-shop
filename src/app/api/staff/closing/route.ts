import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { closingLines, closingTotals, gapNeedsNote } from "@/lib/staff/work/closing";
import { loadClosing, missingTable, NEED_055 } from "@/lib/staff/work/closing-server";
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
    return NextResponse.json(await loadClosing(admin, settings, week));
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
    const st = page.stalls.find((s) => s.stall.id === v.stall_id);
    if (!st) return jsonError("הדוכן לא נמצא", 404);
    // Recompute from today's numbers with the donations typed in.
    const lines = closingLines({
      products: page.products,
      dropped: Object.fromEntries(st.lines.map((l) => [l.product_id, l.dropped])),
      transfersIn: Object.fromEntries(st.lines.map((l) => [l.product_id, l.transfers_in])),
      transfersOut: Object.fromEntries(st.lines.map((l) => [l.product_id, l.transfers_out])),
      sold: Object.fromEntries(st.lines.map((l) => [l.product_id, l.sold])),
      orders: Object.fromEntries(st.lines.map((l) => [l.product_id, l.orders])),
      savedDonated: v.donated,
    });
    if (gapNeedsNote(lines) && !v.gap_note) return jsonError("יש פער של 3 זרים או יותר: כתבו הסבר קצר.", 400);
    const totals = closingTotals(lines);
    const { error } = await admin.from("stall_closings").upsert(
      {
        work_date: page.friday,
        stall_id: v.stall_id,
        lines: lines.map(({ title: _t, ...l }) => l),
        donated_total: totals.donated,
        gap_total: totals.gap,
        gap_note: v.gap_note || null,
        cash_expected: st.cashExpected,
        cash_counted: v.cash_counted,
        closed_by: guard.session.employee.id,
        closed_at: new Date().toISOString(),
      },
      { onConflict: "work_date,stall_id" },
    );
    if (error) {
      if (missingTable(error, "stall_closings")) return jsonError(NEED_055, 409);
      throw error;
    }
    return NextResponse.json({ ok: true, totals });
  } catch (e) {
    console.error("staff/closing POST failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}
