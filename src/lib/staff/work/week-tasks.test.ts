import { describe, expect, it } from "vitest";
import { isWeekStart, lastWeekBefore, missing068, tasksOf, type WeekTaskRow } from "./week-tasks";

const W = "2027-01-03";
const row = (id: string, from_week: string, to_week: string | null, over: Partial<WeekTaskRow> = {}): WeekTaskRow => ({
  id,
  title: id,
  kind: null,
  from_week,
  to_week,
  created_at: `2026-12-29T10:0${id.length}:00Z`,
  ...over,
});

describe("the week's tasks", () => {
  it("every week, only one week, and one that was taken off: earlier weeks keep it", () => {
    const rows = [row("a", "2026-12-27", null), row("bb", W, W), row("ccc", "2026-12-27", lastWeekBefore(W)), row("dddd", "2027-01-10", null)];
    expect(tasksOf(rows, [], W).map((t) => [t.id, t.every])).toEqual([
      ["a", true],
      ["bb", false],
    ]);
    expect(tasksOf(rows, [], "2026-12-27").map((t) => t.id)).toEqual(["a", "ccc"]);
    // Taken off in the very week it was added: nowhere.
    expect(tasksOf([row("x", W, lastWeekBefore(W))], [], W)).toEqual([]);
    expect(tasksOf([row("x", W, lastWeekBefore(W))], [], lastWeekBefore(W))).toEqual([]);
  });

  it("the mark says who and when", () => {
    const [t] = tasksOf([row("a", W, null, { kind: "greetings" })], [{ task_id: "a", done_at: "2027-01-05T10:00:00Z", by: "דני" }], W);
    expect(t).toMatchObject({ greetings: true, equipment: false, done: { at: "2027-01-05T10:00:00Z", by: "דני" } });
  });

  it("a week starts on Sunday; a missing table is recognised", () => {
    expect(isWeekStart(W)).toBe(true);
    expect(isWeekStart("2027-01-04")).toBe(false);
    expect(missing068({ code: "PGRST205" })).toBe(true);
    expect(missing068({ code: "23514", message: "week_tasks check" })).toBe(false);
  });
});
