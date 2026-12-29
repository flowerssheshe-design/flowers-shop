import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { canManageTeam } from "@/lib/staff/access";
import { requireStaff } from "@/lib/staff/guard";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { inOrderWeek } from "@/lib/staff/order-week";
import { businessWeekOf, currentBusinessWeek } from "@/lib/staff/week";
import { weekOrdersRange } from "@/lib/staff/work/ranges";
import { NEED_068, isWeekStart, lastWeekBefore, missing068, tasksOf, type Greeting, type WeekTaskMark, type WeekTaskRow, type WeekTasksResponse } from "@/lib/staff/work/week-tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Week = z.string().refine(isWeekStart, "שבוע לא תקין");
const Id = z.string().uuid();
const refused = (e: { message?: string; code?: string }, where: string) => (missing068(e) ? jsonError(NEED_068, 409) : serverError(e, where));

/** The checklist of ?week=YYYY-MM-DD (a Sunday; default: this week). The ops manager and the owners. */
export async function GET(req: Request) {
  const guard = await requireStaff("stalls");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const param = new URL(req.url).searchParams.get("week");
  if (param && !isWeekStart(param)) return jsonError("שבוע לא תקין", 400);
  try {
    const admin = createAdminClient();
    const settings = await getServerSettings();
    const week = param ?? currentBusinessWeek(settings).weekStart;
    const [tasks, marks, items, stalls, orders] = await Promise.all([
      admin.from("week_tasks").select("id, title, kind, from_week, to_week, created_at").lte("from_week", week),
      admin.from("week_task_marks").select("task_id, done_at, employees(full_name)").eq("week_start", week),
      admin.from("stall_equipment_items").select("name").eq("is_active", true).order("sort_order"),
      admin.from("stalls").select("name").eq("is_active", true).order("name"),
      inOrderWeek(
        admin,
        admin.from("orders").select("id, customer_name, greeting_note").in("status", ["approved", "pending_payment", "completed"]).not("greeting_note", "is", null),
        weekOrdersRange(businessWeekOf(week, settings), settings),
        week,
      ),
    ]);
    const err = tasks.error ?? marks.error;
    if (err) {
      if (missing068(err)) return NextResponse.json({ ready: false, week, tasks: [], greetings: [], equipment: { items: [], stalls: [] } } satisfies WeekTasksResponse);
      return serverError(err, "week tasks GET");
    }
    const marked = ((marks.data ?? []) as unknown as { task_id: string; done_at: string; employees: { full_name: string } | null }[]).map((m): WeekTaskMark => ({
      task_id: m.task_id,
      done_at: m.done_at,
      by: m.employees?.full_name ?? null,
    }));
    // Without the cards or the equipment the list still works.
    if (orders.error) console.error("week tasks greetings:", orders.error.message);
    const names = (rows: unknown) => ((rows ?? []) as { name: string }[]).map((r) => String(r.name));
    const equipment = { items: names(items.data), stalls: names(stalls.data) };
    const greetings: Greeting[] = ((orders.data ?? []) as { id: string; customer_name: string | null; greeting_note: string | null }[])
      .map((o) => ({ id: String(o.id), name: String(o.customer_name ?? ""), text: String(o.greeting_note ?? "").trim() }))
      .filter((g) => g.text !== "");
    return NextResponse.json({ ready: true, week, tasks: tasksOf((tasks.data ?? []) as WeekTaskRow[], marked, week), greetings, equipment } satisfies WeekTasksResponse);
  } catch (e) {
    return serverError(e, "week tasks GET");
  }
}

const Mark = z.object({ id: Id, week: Week, done: z.boolean() });

/** ✓ or taking it back. */
export async function PATCH(req: Request) {
  const guard = await requireStaff("stalls");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const parsed = await parseBody(req, Mark);
  if (!parsed.ok) return parsed.response;
  const { id, week, done } = parsed.data;
  try {
    const marks = createAdminClient().from("week_task_marks");
    // A second tap keeps who did it first, and when.
    const { error } = done
      ? await marks.upsert({ task_id: id, week_start: week, done_by: guard.session.employee.id }, { onConflict: "task_id,week_start", ignoreDuplicates: true })
      : await marks.delete().eq("task_id", id).eq("week_start", week);
    if (error) return refused(error, "week tasks PATCH");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e, "week tasks PATCH");
  }
}

const Add = z.object({ title: z.string().trim().min(2, "כתבו מה צריך לעשות").max(120), week: Week, every: z.boolean() });

/** A new task, every week from this one or only this week. Owners only. */
export async function POST(req: Request) {
  const guard = await requireStaff("payroll", canManageTeam);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const parsed = await parseBody(req, Add);
  if (!parsed.ok) return parsed.response;
  const { title, week, every } = parsed.data;
  try {
    const { error } = await createAdminClient()
      .from("week_tasks")
      .insert({ title, from_week: week, to_week: every ? null : week, created_by: guard.session.employee.id });
    if (error) return refused(error, "week tasks POST");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e, "week tasks POST");
  }
}

const Off = z.object({ id: Id, week: Week, /** Undo: bring it back as it was. */ back: z.enum(["every", "once"]).optional() });

/** Takes a task off from this week on (earlier weeks keep it), or brings it back. Owners only. */
export async function DELETE(req: Request) {
  const guard = await requireStaff("payroll", canManageTeam);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const parsed = await parseBody(req, Off);
  if (!parsed.ok) return parsed.response;
  const { id, week, back } = parsed.data;
  try {
    const to_week = back === "every" ? null : back === "once" ? week : lastWeekBefore(week);
    const { error } = await createAdminClient().from("week_tasks").update({ to_week }).eq("id", id);
    if (error) return refused(error, "week tasks DELETE");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e, "week tasks DELETE");
  }
}
