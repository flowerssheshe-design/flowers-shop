import type { PaySummaryPerson } from "./pay-summary";

export type PaidSlice = { key: string; name: string; amount: number };

/**
 * "שולם עד עכשיו" as a pie (owner, 2026-12-09): each person's pay in weeks
 * from `fromWeek` on (null = since the start), the biggest `top` as their own
 * slice and the rest together as "אחרים". Nothing paid is left out.
 */
export function paidSlices(people: PaySummaryPerson[], fromWeek: string | null, top = 4, budgetName = "תקציב שלא חולק"): PaidSlice[] {
  const rows = people
    .map((p) => ({
      key: p.key,
      name: p.kind === "budget" ? budgetName : p.full_name,
      amount: Math.round(Object.entries(p.byWeek).reduce((a, [w, n]) => (fromWeek === null || w >= fromWeek ? a + n : a), 0) * 100) / 100,
    }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  if (rows.length <= top + 1) return rows;
  const rest = rows.slice(top);
  return [
    ...rows.slice(0, top),
    { key: "others", name: `אחרים (${rest.length})`, amount: Math.round(rest.reduce((a, r) => a + r.amount, 0) * 100) / 100 },
  ];
}
