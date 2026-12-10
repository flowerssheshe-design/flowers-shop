import { describe, expect, it } from "vitest";
import { compareClosings, type CompareStall } from "./closing-compare";

const line = (product_id: string, dropped: number, sold: number) => ({ product_id, dropped, transfers_in: 0, transfers_out: 0, sold, orders: 0 });

const stalls: CompareStall[] = [
  // Closed by the seller and finalised by the ops manager, who found 50 more.
  { stall: { id: "a", name: "פינתי" }, lines: [line("rose", 10, 6)], cashExpected: 300, saved: { cash_counted: 300, donated: { rose: 3 } } },
  // Closed by the seller only: 100 short, and one bouquet missing.
  { stall: { id: "b", name: "צפונית" }, lines: [line("rose", 10, 8)], cashExpected: 400, saved: null },
  // Still open: left out.
  { stall: { id: "c", name: "כניסה" }, lines: [line("rose", 10, 2)], cashExpected: 100, saved: null },
];

describe("compareClosings", () => {
  const rows = compareClosings(stalls, {
    a: { left: { rose: 3 }, cash: 350, openingCash: 100 },
    b: { left: { rose: 1 }, cash: 400, openingCash: 100 },
  });

  it("leaves out stalls nobody closed, biggest money gap first", () => {
    expect(rows.map((r) => r.stall_id)).toEqual(["b", "a"]);
  });

  it("takes the opening change off the seller's till", () => {
    const a = rows.find((r) => r.stall_id === "a")!;
    expect(a.cash).toEqual({ list: 300, seller: 250, final: 300 });
    expect(a.cashGap).toBe(0);
    expect(a.finalChanged).toBe(true);
  });

  it("uses the seller's count when there is no final closing", () => {
    const b = rows.find((r) => r.stall_id === "b")!;
    expect(b.cash).toEqual({ list: 400, seller: 300, final: null });
    expect(b.cashGap).toBe(-100);
    expect(b.left).toEqual({ list: 2, seller: 1, final: null });
    expect(b.leftGap).toBe(1);
    expect(b.finalChanged).toBe(false);
  });
});
