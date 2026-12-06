import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { notConfigured, serverError } from "@/lib/staff/owner/api";
import { NEED_059, approveWeekSummary, loadWeekSummary } from "@/lib/staff/owner/week-summary-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The owner's weekly summary (?week=any date in the week; default the last Friday's week). */
export async function GET(req: Request) {
  const guard = await requireStaff("summary");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  try {
    const data = await loadWeekSummary(createAdminClient(), new URL(req.url).searchParams.get("week"));
    return NextResponse.json(data);
  } catch (e) {
    return serverError("summary", e);
  }
}

const ApproveSchema = z.object({ weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** "אישור השבוע". */
export async function POST(req: Request) {
  const guard = await requireStaff("summary");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const parsed = ApproveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "נתונים לא תקינים" }, { status: 400 });
  try {
    const r = await approveWeekSummary(createAdminClient(), parsed.data.weekStart, guard.session.employee.id);
    if (r === "missing") return NextResponse.json({ error: NEED_059 }, { status: 409 });
    return NextResponse.json({ ok: true, approvedAt: new Date().toISOString() });
  } catch (e) {
    return serverError("summary approve", e);
  }
}
