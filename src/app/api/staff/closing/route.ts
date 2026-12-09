import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { closingLines, closingTotals, gapNeedsNote } from "@/lib/staff/work/closing";
import { fridayOf, loadClosing, missingTable, NEED_055 } from "@/lib/staff/work/closing-server";
import { jsonError, parseBody, workContext } from "@/lib/staff/work/server";
import { dayRange } from "@/lib/staff/work/ranges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** The Friday closing page: per stall, dropped / sold / donated / gap and the cash. */
export async function GET() {
  const guard = await requireStaff("closing");
  if (!guard.ok) return guard.response;
  try {
    const { admin, settings, week } = await workContext();
    // What each seller counted at closing (migration 061) and the stalls' Bit / PayBox sales, alongside the closing itself.
    const friday = fridayOf(week);
    const day = dayRange(friday);
    const [page, countsRes, salesRes] = await Promise.all([
      loadClosing(admin, settings, week),
      admin.from("stall_counts").select("stall_id, kind, counts, cash_counted, created_at").eq("work_date", friday),
      admin
        .from("orders")
        .select("stall_id, total_amount, payment_method, status")
        .eq("order_type", "stall")
        .eq("status", "completed")
        .gte("created_at", day.from)
        .lt("created_at", day.to),
    ]);
    // The seller's "סגרתי דוכן" (what is left, the cash in the till) and the change put in the till at "פתחתי דוכן".
    const seller: Record<string, { left: Record<string, number>; cash: number | null; at: string; openingCash: number | null }> = {};
    const opening: Record<string, number | null> = {};
    const rows = countsRes.error ? [] : countsRes.data ?? [];
    for (const c of rows) if (c.kind === "open") opening[String(c.stall_id)] = c.cash_counted === null ? null : Number(c.cash_counted);
    for (const c of rows) {
      if (c.kind !== "close") continue;
      seller[String(c.stall_id)] = {
        left: (c.counts ?? {}) as Record<string, number>,
        cash: c.cash_counted === null ? null : Number(c.cash_counted),
        at: String(c.created_at),
        openingCash: opening[String(c.stall_id)] ?? null,
      };
    }
    const digital: Record<string, number> = {};
    for (const o of salesRes.data ?? []) {
      if (o.payment_method === "bit" || o.payment_method === "paybox") {
        digital[String(o.stall_id)] = (digital[String(o.stall_id)] ?? 0) + (Number(o.total_amount) || 0);
      }
    }
    return NextResponse.json({ ...page, seller, digital, countsReady: !countsRes.error });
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
    return NextResponse.json({ ok: true, totals });
  } catch (e) {
    console.error("staff/closing POST failed:", e);
    return jsonError("השמירה נכשלה. נסו שוב.", 500);
  }
}
