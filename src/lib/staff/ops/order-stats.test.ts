import { describe, expect, it } from "vitest";
import { DIRECT, orderStats } from "./order-stats";

const item = (title: string, qty: number) => ({ productId: title, title, qty, price: 50 });

describe("orderStats", () => {
  const rows = [
    { status: "approved", total_amount: 100, items: [item("ורדים", 2)], customer_name: "רונית", customer_phone: "050-111", tracking_link_id: "L1", payment_method: "bit", fulfillment_type: "delivery" },
    { status: "completed", total_amount: 50, items: [item("ורדים", 1)], customer_name: "רונית", customer_phone: "050111", payment_method: "cash", delivery_type: "pickup" },
    { status: "approved", total_amount: 60, items: [item("חמניות", 1)], customer_name: "משה", customer_phone: "052-2", payment_method: "bit" },
    { status: "cancelled", total_amount: 999, items: [item("ורדים", 9)], customer_name: "בוטל", customer_phone: "053" },
  ];
  const s = orderStats(rows, (id) => (id === "L1" ? "שובי" : null));

  it("leaves cancelled orders out", () => {
    expect(s.orders).toBe(3);
    expect(s.revenue).toBe(210);
  });
  it("counts where orders came from", () => {
    expect(s.sources).toEqual([
      { label: DIRECT, orders: 2 },
      { label: "שובי", orders: 1 },
    ]);
  });
  it("ranks bouquets and customers (same phone, any format)", () => {
    expect(s.bouquets[0]).toEqual({ title: "ורדים", qty: 3 });
    expect(s.customers[0]).toMatchObject({ name: "רונית", orders: 2, total: 150 });
  });
  it("splits delivery and payment", () => {
    expect([s.delivery, s.pickup]).toEqual([1, 2]);
    expect(s.pay).toEqual({ bit: 2, paybox: 0, cash: 1 });
  });
});
