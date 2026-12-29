import { expect, it } from "vitest";
import { lineTotal, unitFromTotal } from "./unit-cost";

it("a sum that was typed comes back as it was typed", () => {
  for (const qty of [1, 3, 7, 19, 40]) for (const sum of [50, 100, 333, 1000]) expect(lineTotal(unitFromTotal(sum, qty), qty)).toBe(sum);
  expect(lineTotal(12.5, 3)).toBe(37.5);
  expect(unitFromTotal(100, 0)).toBe(0);
});
