import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/staff/guard";
import { reopenWeek, runCloseWeekByHand, setWeekRemoved } from "@/lib/staff/owner/week-close-store";
import { WeekActionError } from "@/lib/staff/owner/week-close";
import { badRequest, notConfigured, readJson, serverError } from "@/lib/staff/owner/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { WeekEditSchema, loadWeekEdit, saveWeekEdit } from "@/lib/staff/owner/week-edit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The week edit window: saved pay, one-off payments and corrections of one week. */
export async function GET(_req: Request, props: { params: Promise<{ weekStart: string }> }) {
  const params = await props.params;
  const guard = await requireStaff("money");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  if (!WEEK_RE.test(params.weekStart)) return badRequest("שבוע לא תקין");
  try {
    return NextResponse.json(await loadWeekEdit(createAdminClient(), params.weekStart));
  } catch (e) {
    if (e instanceof WeekActionError) return NextResponse.json({ error: e.message }, { status: 404 });
    return serverError("week edit GET", e);
  }
}

/** Saves the week edit window: each person's pay (closed weeks) and the corrections. */
export async function PUT(req: Request, props: { params: Promise<{ weekStart: string }> }) {
  const params = await props.params;
  const guard = await requireStaff("money");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  if (!WEEK_RE.test(params.weekStart)) return badRequest("שבוע לא תקין");
  const parsed = WeekEditSchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "נתונים לא תקינים");
  try {
    await saveWeekEdit(createAdminClient(), params.weekStart, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof WeekActionError) return NextResponse.json({ error: e.message }, { status: 409 });
    return serverError("week edit PUT", e);
  }
}

const ACTIONS =["reopen", "close", "remove", "restore"] as const;
type Action = (typeof ACTIONS)[number];

/**
 * A past week on the money page:
 *   reopen  – "פתח לעריכה": a closed week is open again (schedule, budget, pay can change).
 *   close   – "סגור שוב": closes a reopened week, with the updated data.
 *   remove  – "מחק מהכסף": the week is no longer counted on the money pages.
 *   restore – "החזר": counted again.
 */
export async function PATCH(req: Request, props: { params: Promise<{ weekStart: string }> }) {
  const params = await props.params;
  const guard = await requireStaff("money");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;

  const weekStart = params.weekStart;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return badRequest("שבוע לא תקין");
  const body = (await readJson(req)) as { action?: string } | null;
  const action = body?.action as Action | undefined;
  if (!action || !ACTIONS.includes(action)) return badRequest("פעולה לא מוכרת");

  try {
    if (action === "reopen") await reopenWeek(weekStart);
    else if (action === "close") await runCloseWeekByHand(weekStart);
    else await setWeekRemoved(weekStart, action === "remove");
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof WeekActionError) return NextResponse.json({ error: e.message }, { status: 409 });
    return serverError("week action", e);
  }
}
