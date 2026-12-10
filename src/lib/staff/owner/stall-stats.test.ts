import { describe, expect, it } from "vitest";
import { buildStallStats, sortStalls, type StallStatsInput } from "./stall-stats";
import type { OrderRow, PayrollLine } from "./week-math";

const sale = (id: string, stall: string, at: string, qty: number, price: number, productId = "rose"): OrderRow => ({
  id,
  created_at: at,
  status: "completed",
  order_type: "stall",
  stall_id: stall,
  total_amount: qty * price,
  items: [{ productId, title: productId === "rose" ? "ורדים" : "ליליות", qty, price }],
});

const pay = (employee_id: string, amount: number): PayrollLine => ({
  employee_id,
  full_name: employee_id,
  role: "employee",
  shifts: 1,
  hours: 5,
  deliveries: 0,
  amount,
  fromResponsibility: 0,
});

// Two Fridays: 12.12 (week from 7.12) and 19.12 (week from 14.12). Sales at 10:30 Israel time.
const input: StallStatsInput = {
  weeks: [
    {
      weekStart: "2026-12-07",
      friday: "2026-12-11",
      payrollLines: [pay("dana", 200), pay("avi", 300)],
      shifts: [
        { employee_id: "dana", work_date: "2026-12-11", start_time: "09:00", end_time: "14:00", stall_id: "a" },
        { employee_id: "avi", work_date: "2026-12-11", start_time: "09:00", end_time: "14:00", stall_id: "b" },
      ],
      had: { a: 10, b: 10 },
    },
    {
      weekStart: "2026-12-14",
      friday: "2026-12-18",
      payrollLines: [pay("dana", 200)],
      shifts: [{ employee_id: "dana", work_date: "2026-12-18", start_time: "09:00", end_time: "14:00", stall_id: "b" }],
      had: {},
    },
  ],
  orders: [
    sale("1", "a", "2026-12-11T08:30:00Z", 8, 50),
    sale("2", "b", "2026-12-11T08:30:00Z", 4, 50, "lily"),
    sale("3", "b", "2026-12-18T08:30:00Z", 10, 50),
    // A website order is not a stall sale.
    { ...sale("4", "a", "2026-12-11T08:30:00Z", 3, 50), order_type: "preorder" },
    { ...sale("5", "a", "2026-12-11T08:30:00Z", 3, 50), status: "cancelled" },
  ],
  products: [
    { id: "rose", title: "ורדים", cost_price: 20 } as never,
    { id: "lily", title: "ליליות", cost_price: 25 } as never,
  ],
  stalls: [
    { id: "a", name: "פינתי" },
    { id: "b", name: "צפונית" },
  ],
};

describe("buildStallStats", () => {
  const s = buildStallStats(input);
  const a = s.stalls.find((x) => x.stall_id === "a")!;
  const b = s.stalls.find((x) => x.stall_id === "b")!;

  it("counts only stall sales that were not cancelled", () => {
    expect(a.revenue).toBe(400);
    expect(a.bouquets).toBe(8);
    expect(b.revenue).toBe(700);
  });

  it("takes off the bouquets' cost and the sellers' pay by hours", () => {
    expect(a.cost).toBe(160);
    expect(a.pay).toBe(200);
    expect(a.profit).toBe(40);
    // 4 lilies at 25 + 10 roses at 20, Avi's 300 and Dana's second week 200.
    expect(b.cost).toBe(300);
    expect(b.pay).toBe(500);
    expect(b.profit).toBe(-100);
  });

  it("works out per hour, per Friday, sold share, wins and the trend", () => {
    expect(a.perHour).toBe(80);
    expect(b.perFriday).toBe(350);
    expect(a.soldPct).toBe(80);
    expect(b.soldPct).toBe(40);
    expect(a.wins).toBe(1);
    expect(b.wins).toBe(1);
    expect(b.trend).toEqual([200, 500]);
    expect(a.peakHour).toBe("10:00");
    expect(b.topBouquet).toEqual({ title: "ורדים", qty: 10 });
    expect(s.totals.revenue).toBe(1100);
  });

  it("sorts by the picked number, unknowns last", () => {
    expect(sortStalls(s.stalls, "profit").map((x) => x.stall_id)).toEqual(["a", "b"]);
    expect(sortStalls(s.stalls, "revenue").map((x) => x.stall_id)).toEqual(["b", "a"]);
  });
});
