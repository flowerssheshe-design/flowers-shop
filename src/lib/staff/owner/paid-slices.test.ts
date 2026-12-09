import { describe, expect, it } from "vitest";
import { paidSlices } from "./paid-slices";
import type { PaySummaryPerson } from "./pay-summary";

const p = (key: string, byWeek: Record<string, number>, kind: PaySummaryPerson["kind"] = "employee"): PaySummaryPerson => ({
  key,
  employee_id: key,
  full_name: key,
  kind,
  total: Object.values(byWeek).reduce((a, b) => a + b, 0),
  fromEntries: 0,
  byWeek,
});

describe("paidSlices", () => {
  const people = [
    p("a", { "2026-11-01": 100, "2026-12-06": 300 }),
    p("b", { "2026-12-06": 200 }),
    p("c", { "2026-11-01": 50 }),
    p("d", { "2026-12-06": 40 }),
    p("e", { "2026-12-06": 30 }),
    p("f", { "2026-12-06": 20 }),
    p("budget", { "2026-12-06": 10 }, "budget"),
  ];
  it("biggest first, the rest as others", () => {
    expect(paidSlices(people, null).map((s) => [s.name, s.amount])).toEqual([
      ["a", 400],
      ["b", 200],
      ["c", 50],
      ["d", 40],
      ["אחרים (3)", 60],
    ]);
  });
  it("counts only weeks from the period, drops people with nothing", () => {
    expect(paidSlices(people, "2026-12-01", 10).map((s) => [s.name, s.amount])).toEqual([
      ["a", 300],
      ["b", 200],
      ["d", 40],
      ["e", 30],
      ["f", 20],
      ["תקציב שלא חולק", 10],
    ]);
  });
});
