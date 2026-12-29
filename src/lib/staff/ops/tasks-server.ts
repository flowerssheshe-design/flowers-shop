import "server-only";
import { defaultSummaryWeek } from "@/lib/staff/owner/week-summary-server";
import type { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { approvesOrders, canManageTeam, hasRole, type StaffIdentity } from "@/lib/staff/access";
import { addDays, currentBusinessWeek, israelWeekday } from "@/lib/staff/week";
import { formatILS } from "@/lib/utils";
import { loadPaymentsView } from "@/lib/staff/owner/payments-server";
import { carryBudgetForward } from "@/lib/staff/owner/data";
import { weekOrdersRange } from "@/lib/staff/work/ranges";
import { loadStallSplit } from "./stall-split-server";
import type { Task } from "./tasks";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * What is still open this week, worked out from the data (nothing is stored):
 * once a thing is done, its task disappears by itself. Only the current
 * business week counts: when the week closes, last week's tasks are gone and
 * the new week's tasks start.
 * Owners get the owner tasks; owners and shift managers get the shift tasks;
 * whoever approves orders gets the order task.
 */
export async function loadTasks(admin: Admin, who: StaffIdentity, now: Date = new Date()): Promise<Task[]> {
  const settings = await getServerSettings();
  const week = currentBusinessWeek(settings, now);
  const friday = addDays(week.weekStart, 5);
  const weekday = israelWeekday(now);
  const owner = canManageTeam(who);
  const ops = owner || hasRole(who, "ops_manager");
  const tasks: Task[] = [];
  const range = weekOrdersRange(week, settings);
  await carryBudgetForward(admin, week.weekStart);

  // Everything else in one round (each trip to the database is slow): the
  // reads below that only some people need start here too, and are awaited
  // where they are used.
  const summaryWeek = defaultSummaryWeek(settings, now);
  const paymentsP = owner ? loadPaymentsView(admin, now).catch(() => null) : Promise.resolve(null);
  const summaryP =
    owner && (summaryWeek.weekStart !== week.weekStart || weekday === 6)
      ? admin.from("business_weeks").select("summary_approved_at").eq("week_start", summaryWeek.weekStart).maybeSingle()
      : Promise.resolve(null);
  // Before migration 056 there is no proposal: the column read fails and counts as "not proposed".
  const proposalP = ops
    ? admin.from("business_weeks").select("supplier_proposed_at").eq("week_start", week.weekStart).maybeSingle()
    : Promise.resolve(null);
  const splitP = ops && weekday <= 5 ? loadStallSplit(admin, { now }).catch(() => null) : Promise.resolve(null);
  // Nothing may stay unhandled if this returns early (a closed week).
  void Promise.allSettled([paymentsP, summaryP, proposalP, splitP]);

  const [bwRes, budgetRes, stallsRes, shiftsRes, courierRes, allocRes, pendingRes] = await Promise.all([
    admin.from("business_weeks").select("supplier_ordered_at, closed_at").eq("week_start", week.weekStart).maybeSingle(),
    admin.from("weekly_budgets").select("amount").eq("week_start", week.weekStart).maybeSingle(),
    admin.from("stalls").select("id, name").eq("is_active", true).order("sort_order"),
    admin.from("shifts").select("stall_id, shift_type").eq("work_date", friday),
    admin.from("week_assignments").select("employee_id").eq("week_start", week.weekStart).eq("assignment", "courier").maybeSingle(),
    admin.from("weekly_pay_allocations").select("amount").eq("week_start", week.weekStart),
    admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_payment")
      .neq("order_type", "stall")
      .gte("created_at", range.from)
      .lt("created_at", range.to),
  ]);

  // A week that was already closed has no tasks left.
  if ((bwRes.data as { closed_at?: string | null } | null)?.closed_at) return [];

  // ---------- Owner ----------
  if (owner) {
    const payments = await paymentsP;
    if (payments) {
      // This week's pay only, from Friday (the stall day). Earlier weeks are on the pay page.
      const due = payments.weeks
        .filter((w) => w.isCurrent && weekday >= 5)
        .flatMap((w) => w.people.filter((p) => p.left > 0).map((p) => ({ ...p, week: w.weekStart })));
      if (due.length > 0) {
        const byPerson = new Map<string, { name: string; left: number }>();
        for (const p of due) {
          const cur = byPerson.get(p.employee_id) ?? { name: p.full_name, left: 0 };
          cur.left += p.left;
          byPerson.set(p.employee_id, cur);
        }
        tasks.push({
          id: "pay-employees",
          group: "owner",
          title: "לשלם לעובדים",
          detail: Array.from(byPerson.values())
            .map((p) => `${p.name}: ${formatILS(Math.round(p.left * 100) / 100)}`)
            .join(" · "),
          href: "/staff/payroll",
        });
      }
    }
    if (!budgetRes.error && !budgetRes.data) {
      tasks.push({ id: "set-budget", group: "owner", title: "לקבוע את תקציב השכר לשבוע", href: "/staff/stalls" });
    }
    // From Saturday until approved: last Friday's summary (migration 059; nothing before it).
    const summaryRes = await summaryP;
    if (summaryRes) {
      const { data: sw, error: swErr } = summaryRes;
      if (!swErr && sw && !(sw as { summary_approved_at?: string | null }).summary_approved_at) {
        tasks.push({ id: "approve-summary", group: "owner", title: "לעבור על סיכום השבוע ולאשר", href: "/staff/summary" });
      }
    }
  }

  // ---------- Tuesday: the ops manager proposes the supplier list, the owner approves ----------
  const ordered = Boolean((bwRes.data as { supplier_ordered_at?: string | null } | null)?.supplier_ordered_at);
  if (ops && !ordered) {
    const prop = (await proposalP)?.data;
    const proposed = Boolean((prop as { supplier_proposed_at?: string | null } | null)?.supplier_proposed_at);
    const deadline = week.supplierOrderAt.toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", weekday: "long", hour: "2-digit", minute: "2-digit" });
    if (owner && proposed) {
      tasks.push({
        id: "supplier-approve",
        group: "owner",
        title: "לאשר את ההזמנה לספק",
        detail: `מנהל התפעול שלח רשימה. אם לא תאשרו עד ${deadline}, היא תאושר לבד.`,
        href: "/staff/supplier",
      });
    } else if (!proposed) {
      tasks.push({
        id: "supplier-order",
        group: "ops",
        title: "רשימה לספק: להכין ולשלוח לאישור",
        detail: `אם לא תאושר עד ${deadline}, הרשימה המוצעת תאושר לבד`,
        href: "/staff/supplier",
      });
    }
  }

  // ---------- Shift manager (until the stall day is over) ----------
  if (ops && weekday <= 5) {
    const stalls = (stallsRes.data ?? []) as { id: string; name: string }[];
    const shifts = (shiftsRes.data ?? []) as { stall_id: string | null; shift_type: string }[];
    const empty = stalls.filter((s) => !shifts.some((sh) => sh.shift_type === "stall" && sh.stall_id === s.id));
    if (empty.length > 0) {
      tasks.push({ id: "staff-stalls", group: "ops", title: "לשבץ מוכרים לדוכנים", detail: empty.map((s) => s.name).join(", "), href: "/staff/stalls" });
    }
    if (!courierRes.error && !courierRes.data) {
      tasks.push({ id: "pick-courier", group: "ops", title: "לשבץ שליח לשבוע", href: "/staff/stalls" });
    }
    if (!shifts.some((sh) => sh.shift_type === "supply")) {
      tasks.push({ id: "supply-runner", group: "ops", title: "לשבץ מי מביא את הפרחים מהספק", href: "/staff/stalls" });
    }
    const budget = budgetRes.data ? Number((budgetRes.data as { amount: number | string }).amount) : null;
    const allocated = (allocRes.data ?? []).reduce((s, a) => s + (Number((a as { amount: number | string }).amount) || 0), 0);
    if (budget !== null && budget > 0 && allocated < budget) {
      tasks.push({
        id: "split-budget",
        group: "ops",
        title: "לחלק את תקציב השכר",
        detail: `חולק ${formatILS(allocated)} מתוך ${formatILS(budget)}`,
        href: "/staff/stalls",
      });
    }
    // The bouquet split matters once the website sells from stock, until a manager locks it.
    const split = await splitP;
    // before migration 043: no split task
    if (split) {
      if (split.resetAt && !split.lockedAt) {
        tasks.push({
          id: "resplit-bouquets",
          group: "ops",
          title: "לחלק מחדש את הזרים בין הדוכנים",
          detail: `${split.resetNote ?? "מה שהגיע מהספק השתנה."} החלוקה הקודמת בוטלה.`,
          href: "/staff/stalls",
        });
      }
      // Approved = the ops manager saved a split; otherwise the suggestion goes in by itself.
      const approved = split.mode === "count" && split.plan.size > 0;
      if (!split.lockedAt && !split.resetAt && week.phase === "live" && !approved && split.stalls.length > 1) {
        const evening = now >= split.lockAt;
        tasks.push({
          id: "split-bouquets",
          group: "ops",
          title: "לאשר את החלוקה לדוכנים",
          detail: evening
            ? "תזכורת לחמישי בערב: אם לא תאשרו, ההצעה של המערכת תיכנס לבד ותגיע לנהג."
            : "המערכת הציעה חלוקה לפי המכירות בדוכנים. בדקו, תקנו ואשרו.",
          href: "/staff/stalls",
        });
      }
    }
  }

  // ---------- Orders ----------
  if (approvesOrders(who) && (pendingRes.count ?? 0) > 0) {
    tasks.push({
      id: "approve-payments",
      group: "orders",
      title: "לאשר תשלומים של הזמנות",
      detail: `${pendingRes.count} הזמנות מחכות לאישור תשלום (ביט / פייבוקס)`,
      href: "/staff/orders",
    });
  }

  return tasks;
}
