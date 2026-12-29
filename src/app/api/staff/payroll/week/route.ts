import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { addDays, currentBusinessWeek, israelDate } from "@/lib/staff/week";
import { formatTime } from "@/lib/staff/work/format-time";
import { exclusionKey } from "@/lib/staff/owner/payments";
import { carryBudgetForward, isMissingTableError, loadBudgets, loadBusinessWeeks, loadPayContext, loadShifts } from "@/lib/staff/owner/data";
import { buildWeekPlan, parseParts, runWeekSave, type PlanEmployee, type WeekPlanState, type WeekPlanStep } from "@/lib/staff/owner/week-plan";
import type { WeekPlanConflict } from "@/lib/staff/owner/week-plan-types";
import { isoDate } from "@/lib/staff/ops/schemas";
import { resolveWeek } from "@/lib/staff/ops/week-range";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { NEED_062, hasFoldColumns, loadPayrollEmployees, readPayDefaults } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

type Admin = ReturnType<typeof createAdminClient>;

const HALF_SAVED = "השמירה לא הושלמה. נסו שוב.";

/** How the money of someone with two jobs is divided (SavedParts). Holds pay: never a public setting. */
const partsKey = (weekStart: string) => `week_plan_parts:${weekStart}`;

/** What a save changes. Any failed read throws: a save must never be worked out from half the data. */
async function loadChanging(admin: Admin, weekStart: string) {
  const [shifts, courier, budgets, weeks, parts] = await Promise.all([
    loadShifts(admin, weekStart, addDays(weekStart, 6)),
    admin.from("week_assignments").select("employee_id").eq("week_start", weekStart).eq("assignment", "courier").maybeSingle(),
    loadBudgets(admin, [weekStart]),
    loadBusinessWeeks(admin, [weekStart]),
    admin.from("system_settings").select("value").eq("key", partsKey(weekStart)).maybeSingle(),
  ]);
  if (courier.error ?? parts.error) throw courier.error ?? parts.error;
  const budget = budgets.get(weekStart);
  if (!budget) throw new Error("weekly budget could not be read");
  const courierId = (courier.data as { employee_id?: string | null } | null)?.employee_id;
  return {
    closed: Boolean(weeks[0]?.closed_at),
    shifts: shifts.map((x) => ({
      id: String(x.id),
      work_date: String(x.work_date).slice(0, 10),
      start_time: x.start_time,
      end_time: x.end_time,
      shift_type: x.shift_type ?? "",
      stall_id: x.stall_id ? String(x.stall_id) : null,
      employee_id: String(x.employee_id),
    })),
    courierId: courierId ? String(courierId) : null,
    budget: budget.amount,
    allocations: budget.allocations,
    parts: parseParts((parts.data as { value?: unknown } | null)?.value),
  };
}

/** When each stall's seller closed it that Friday (migration 061). Only for a suggestion, so a failed read shows none. */
async function loadClosedAt(admin: Admin, friday: string): Promise<Record<string, string>> {
  const { data, error } = await admin.from("stall_counts").select("stall_id, created_at").eq("work_date", friday).eq("kind", "close");
  if (error) return {};
  return Object.fromEntries(
    ((data ?? []) as { stall_id: string; created_at: string }[])
      .filter((x) => israelDate(new Date(x.created_at)) === friday)
      .map((x) => [String(x.stall_id), formatTime(x.created_at)]),
  );
}

/**
 * Everything the week is built from. This week starts with last week's budget
 * on every pay screen; here too, so they show the same money.
 */
async function loadState(admin: Admin, weekStart: string, currentWeekStart: string): Promise<WeekPlanState> {
  if (weekStart === currentWeekStart) await carryBudgetForward(admin, weekStart);
  const [changing, employees, stalls, defaults, ctx, exclusions, closedAt] = await Promise.all([
    loadChanging(admin, weekStart),
    loadPayrollEmployees(admin),
    admin.from("stalls").select("id, name, is_active").order("sort_order").order("name"),
    readPayDefaults(admin),
    loadPayContext(admin, { strict: true }),
    // ✗ marks (migration 047); missing table = nothing skipped.
    admin.from("payroll_exclusions").select("employee_id, part").eq("week_start", weekStart),
    loadClosedAt(admin, addDays(weekStart, 5)),
  ]);
  const err = stalls.error ?? (isMissingTableError(exclusions.error) ? null : exclusions.error);
  if (err) throw err;
  return {
    ...changing,
    weekStart,
    currentWeekStart,
    employees: employees as unknown as PlanEmployee[],
    stalls: ((stalls.data ?? []) as { id: string; name: string; is_active: boolean | null }[]).map((x) => ({
      id: String(x.id),
      name: x.name,
      is_active: x.is_active === true,
    })),
    defaults,
    ctx,
    closedAt,
    exclusions: new Set(
      ((exclusions.data ?? []) as { employee_id: string; part: string }[]).map((x) => exclusionKey(weekStart, String(x.employee_id), String(x.part))),
    ),
  };
}

/** "ניהול השבוע": who works this Friday, their hours and what it costs. */
export async function GET(req: Request) {
  const guard = await requireStaff("payroll");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  try {
    const settings = await getServerSettings();
    const { weekStart } = resolveWeek(new URL(req.url).searchParams.get("week"), settings);
    const state = await loadState(createAdminClient(), weekStart, currentBusinessWeek(settings).weekStart);
    return NextResponse.json(buildWeekPlan(state));
  } catch (e) {
    return serverError(e, "week plan GET");
  }
}

const hour = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "שעה לא תקינה")
  .nullable();

const value = {
  employeeId: z.string().uuid({ message: "בחרו עובד" }).nullable(),
  start: hour,
  end: hour,
  amount: z
    .number({ invalid_type_error: "כתבו סכום במספרים" })
    .min(0, "הסכום לא יכול להיות שלילי")
    .max(100000, "הסכום גבוה מדי")
    .nullable(),
};

const Body = z.object({
  week: isoDate.refine((d) => {
    // "2026-02-31" is not a date; without this it would silently mean the current week.
    const t = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
  }, "תאריך לא תקין"),
  slots: z
    .array(
      z.object({
        ...value,
        // "courier", "supply:<shift id>", "fold:<shift id>" or "stall:<stall id>:<shift id>"
        key: z.string().regex(/^(courier|(stall:[0-9a-f-]{36}|supply|fold):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/, "אחד המקומות לא מוכר. רעננו את הדף."),
        base: z.object(value),
        placeEmpty: z.boolean().optional(),
        restore: z.boolean().optional(),
      }),
    )
    .max(200),
  reprice: z.boolean().optional(),
  removeElsewhere: z.array(z.string().uuid()).max(200).optional(),
});

/** Runs one step and returns the database error. A shift that is gone meanwhile is found by the next read (runWeekSave). */
async function runStep(admin: Admin, step: WeekPlanStep, weekStart: string, me: string): Promise<unknown> {
  const now = new Date().toISOString();
  switch (step.type) {
    case "dropAllocations":
      return (await admin.from("weekly_pay_allocations").delete().eq("week_start", weekStart).in("employee_id", step.employeeIds)).error;
    case "updateShift":
      return (
        await admin
          .from("shifts")
          .update({ employee_id: step.employee_id, start_time: step.start_time, end_time: step.end_time })
          .eq("id", step.id)
      ).error;
    case "insertShifts":
      // With the id from the plan, so the same shift can never be added twice.
      {
        const rows = step.rows.map((r) => ({ ...r, created_by: me }));
        const { error } = await admin.from("shifts").insert(rows);
        if (error?.code !== "23505") return error;
        // That id is a shift that was moved to another week: a new id then.
        return (await admin.from("shifts").insert(rows.map(({ id: _id, ...r }) => r))).error;
      }
    case "saveParts":
      return (
        await admin.from("system_settings").upsert({ key: partsKey(weekStart), value: step.parts, updated_at: now }, { onConflict: "key" })
      ).error;
    case "setCourier":
      return (
        await admin
          .from("week_assignments")
          .upsert(
            { week_start: weekStart, assignment: "courier", employee_id: step.employeeId, created_by: me },
            { onConflict: "week_start,assignment" },
          )
      ).error;
    case "setBudget":
      return (
        await admin
          .from("weekly_budgets")
          .upsert({ week_start: weekStart, amount: step.amount, set_by: me, updated_at: now }, { onConflict: "week_start" })
      ).error;
    case "saveAllocations":
      // No `note` here, so a note the ops manager wrote stays.
      return (
        await admin.from("weekly_pay_allocations").upsert(
          step.rows.map((r) => ({ ...r, week_start: weekStart, set_by: me, updated_at: now })),
          { onConflict: "week_start,employee_id" },
        )
      ).error;
    case "clearCourier":
      return (await admin.from("week_assignments").delete().eq("week_start", weekStart).eq("assignment", "courier")).error;
    case "deleteShifts":
      return (await admin.from("shifts").delete().in("id", step.ids)).error;
  }
}

/** A turn that wasn't given back (the server stopped midway) ends after this. */
const TURN_MS = 20_000;
const WAIT_MS = 6_000;

/**
 * One save of a week at a time, also between servers: the turn is a row in
 * system_settings, and its key can only be inserted once. It is deleted when
 * the save ends. Null when the turn didn't come in time.
 */
async function takeTurn(admin: Admin, weekStart: string): Promise<{ waited: boolean; release: () => Promise<void> } | null> {
  const key = `week_plan_turn:${weekStart}`;
  const until = Date.now() + WAIT_MS;
  for (let waited = false; ; waited = true) {
    const at = new Date().toISOString();
    const { error } = await admin.from("system_settings").insert({ key, value: true, updated_at: at });
    if (!error) {
      return {
        waited,
        release: async () => {
          // Only our own turn. If this fails, the turn simply runs out.
          const res = await admin.from("system_settings").delete().eq("key", key).eq("updated_at", at);
          if (res.error) console.error("[staff ops] week plan turn:", res.error);
        },
      };
    }
    if (error.code !== "23505") throw error;
    if (Date.now() > until) return null;
    const old = new Date(Date.now() - TURN_MS).toISOString();
    const res = await admin.from("system_settings").delete().eq("key", key).lt("updated_at", old);
    if (res.error) throw res.error;
    await new Promise((done) => setTimeout(done, 150 + Math.random() * 150));
  }
}

/**
 * Saves the rows that changed; called by itself after each change on the
 * screen, and sending the same again writes nothing. The decisions, the order
 * and the check after writing are in owner/week-plan.ts. A row that can't be
 * saved (someone else changed it) doesn't stop the others: the answer is 409
 * with the reasons and the week as it is now.
 */
export async function PUT(req: Request) {
  const guard = await requireStaff("payroll");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  try {
    const settings = await getServerSettings();
    const { weekStart } = resolveWeek(body.data.week, settings);
    const current = currentBusinessWeek(settings).weekStart;
    const admin = createAdminClient();
    const me = guard.session.employee.id;
    let writing = false;
    try {
      const saved = await runWeekSave(body.data, {
        load: async (known) => (known ? { ...known, ...(await loadChanging(admin, weekStart)) } : loadState(admin, weekStart, current)),
        // Checked before anything is saved: a folding shift needs migration 062.
        before: async (steps) => {
          const folds = steps.some((x) => x.type === "insertShifts" && x.rows.some((r) => r.shift_type === "fold"));
          return folds && !(await hasFoldColumns(admin)) ? NEED_062 : null;
        },
        run: async (step) => {
          writing = true;
          const error = await runStep(admin, step, weekStart, me);
          if (error) throw error;
        },
        lock: () => takeTurn(admin, weekStart),
      });
      const refuse = (body: WeekPlanConflict, status: number) => NextResponse.json(body, { status });
      if (!saved.ok) return refuse({ error: saved.error, ...(saved.state ? { plan: buildWeekPlan(saved.state) } : {}) }, saved.status);
      const emptied = body.data.slots.filter((x) => x.employeeId === null).map((x) => x.key);
      const plan = { ...buildWeekPlan(saved.state, emptied), ...(saved.unsplitRemoved > 0 ? { unsplitRemoved: saved.unsplitRemoved } : {}) };
      if (saved.rejected.length === 0) return NextResponse.json(plan);
      return refuse({ error: Array.from(new Set(saved.rejected.map((x) => x.error))).join(". "), plan, rejected: saved.rejected }, 409);
    } catch (e) {
      if (!writing) throw e;
      console.error("[staff ops] week plan PUT stopped midway:", e);
      return jsonError(HALF_SAVED, 500);
    }
  } catch (e) {
    return serverError(e, "week plan PUT");
  }
}
