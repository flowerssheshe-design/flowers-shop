import { describe, expect, it } from "vitest";
import { customersFromOrders, itemsTotal, manualStatus, priceManualItems, repriceItems, sameItems } from "./order-edit";

const A = "a0000000-0000-4000-8000-000000000001";
const B = "b0000000-0000-4000-8000-000000000002";

describe("order edit", () => {
  it("keeps the given price of a bouquet already on the order, new ones at today's price", () => {
    const r = repriceItems(
      [{ productId: A, title: "זר שבת", qty: 2, price: 45 }],
      [
        { productId: A, qty: 3 },
        { productId: B, qty: 1 },
      ],
      [
        { id: A, title: "זר שבת", price_standard: 50 },
        { id: B, title: "טוליפים", price_standard: 60 },
      ],
    );
    expect(r.items).toEqual([
      { productId: A, title: "זר שבת", qty: 3, price: 45 },
      { productId: B, title: "טוליפים", qty: 1, price: 60 },
    ]);
    expect(itemsTotal(r.items, 20)).toBe(215);
  });

  it("drops a line set to 0 and reports an unknown bouquet", () => {
    const r = repriceItems([{ productId: A, title: "x", qty: 1, price: 10 }], [{ productId: A, qty: 0 }, { productId: B, qty: 1 }], []);
    expect(r.items).toEqual([]);
    expect(r.missing).toEqual([B]);
  });

  it("compares items regardless of order", () => {
    const x = [
      { productId: A, title: "", qty: 1, price: 1 },
      { productId: B, title: "", qty: 2, price: 1 },
    ];
    expect(sameItems(x, [...x].reverse())).toBe(true);
    expect(sameItems(x, [{ ...x[0], qty: 2 }, x[1]])).toBe(false);
  });

  it("approves only cash pickup", () => {
    expect(manualStatus("cash", "pickup")).toBe("approved");
    expect(manualStatus("cash", "delivery")).toBe("pending_payment");
    expect(manualStatus("bit", "pickup")).toBe("pending_payment");
  });

  it("finds past customers by name or phone, one per phone", () => {
    const rows = [
      { customer_name: "יעל מור", customer_phone: "054-9988776", created_at: "2026-11-01" },
      { customer_name: "יעל מור כהן", customer_phone: "0549988776", created_at: "2026-12-01", delivery_address: "הרצל 1" },
      { customer_name: "דוד", customer_phone: "050-1112233", created_at: "2026-12-02" },
    ];
    expect(customersFromOrders(rows, "יעל")).toEqual([{ name: "יעל מור כהן", phone: "0549988776", address: "הרצל 1", user_id: null, orders: 2 }]);
    expect(customersFromOrders(rows, "1112").map((c) => c.name)).toEqual(["דוד"]);
  });
});

describe("priceManualItems", () => {
  const products = [
    { id: "a", title: "ורדים", price_standard: 125 },
    { id: "b", title: "חמניות", price_standard: 90 },
  ];
  it("takes the regular customer's discount off today's price", () => {
    const r = priceManualItems([{ productId: "a", qty: 2 }], products, 10);
    expect(r.items[0].price).toBe(113);
    expect(itemsTotal(r.items, 0)).toBe(226);
  });
  it("uses the manager's own price over any discount", () => {
    const r = priceManualItems([{ productId: "a", qty: 1, price: 100 }, { productId: "b", qty: 1 }], products, 10);
    expect(r.items.map((i) => i.price)).toEqual([100, 81]);
  });
});
