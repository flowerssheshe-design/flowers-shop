// "מהלך השבוע": the ops manager's checklist of a week (owner, 2026-12-29).
// The owner writes the tasks in the week plan and sees there what was done.

import { addDays } from "@/lib/staff/week";

export type WeekTaskRow = { id: string; title: string; kind: string | null; from_week: string; to_week: string | null; created_at: string };
export type WeekTaskMark = { task_id: string; done_at: string; by: string | null };

export type WeekTask = {
  id: string;
  title: string;
  /** Comes back every week. */
  every: boolean;
  /** "greetings": the cards to write are listed under it. */
  greetings: boolean;
  /** About the stalls' equipment: the equipment list is shown under it, item by item. */
  equipment: boolean;
  done: { at: string; by: string | null } | null;
};
export type Greeting = { id: string; name: string; text: string };
export type WeekTasksResponse = { ready: boolean; week: string; tasks: WeekTask[]; greetings: Greeting[]; equipment: { items: string[]; stalls: string[] } };

export const NEED_068 = "צריך להריץ את מיגרציה 068 כדי לפתוח את מהלך השבוע.";

/** The table isn't there yet. */
export function missing068(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  return ["42P01", "PGRST205"].includes(err.code ?? "") || /week_task.*(does not exist|schema cache)/i.test(err.message ?? "");
}

export const isWeekStart = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).getUTCDay() === 0;

/** The tasks of one week, in the order they were written, with what was marked in it. */
export function tasksOf(rows: readonly WeekTaskRow[], marks: readonly WeekTaskMark[], week: string): WeekTask[] {
  const done = new Map(marks.map((m) => [m.task_id, m]));
  return rows
    .filter((t) => t.from_week <= week && (t.to_week === null || week <= t.to_week))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .map((t) => {
      const m = done.get(t.id);
      return {
        id: t.id,
        title: t.title,
        every: t.to_week !== t.from_week,
        greetings: t.kind === "greetings",
        equipment: t.kind === null && t.title.includes("ציוד"),
        done: m ? { at: m.done_at, by: m.by } : null,
      };
    });
}

/** Taking a task off from this week on: the weeks before keep it. */
export const lastWeekBefore = (week: string) => addDays(week, -7);
