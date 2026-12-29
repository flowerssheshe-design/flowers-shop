import { describe, expect, it } from "vitest";
import { phoneAfterChange, rolesWithoutOrders, type ManagerPerson } from "./order-manager";
import { isPastOrder, restoredStatus } from "./orders";

const p = (phone: string, roles: string[]): ManagerPerson => ({ id: "d", phone, role: (roles[0] ?? "worker") as never, roles, is_active: true });
const dana = p("0502222222", ["ops_manager", "customer_manager"]);

describe("the orders manager's number", () => {
  it("only their own role is taken off", () => {
    expect(rolesWithoutOrders({ role: "ops_manager", roles: ["ops_manager", "marketing"] })).toEqual(["ops_manager"]);
    expect(rolesWithoutOrders({ role: "worker", roles: [] })).toEqual([]);
  });
  it("follows whoever holds the role, and goes back to the shop when no one does", () => {
    expect(phoneAfterChange("0501111111", null, dana)).toBe("0502222222");
    expect(phoneAfterChange("0502222222", dana, { ...dana, phone: "0503333333" })).toBe("0503333333");
    expect(phoneAfterChange("0502222222", dana, { ...dana, roles: ["ops_manager"] })).toBe("");
    expect(phoneAfterChange("0502222222", dana, { ...dana, is_active: false })).toBe("");
    expect(phoneAfterChange("0502222222", dana, null)).toBe("");
  });
  it("nothing changes for anyone else", () => {
    const seller = p("0502222222", []);
    expect(phoneAfterChange("0502222222", dana, dana)).toBeUndefined();
    expect(phoneAfterChange("0502222222", seller, null)).toBeUndefined();
    expect(phoneAfterChange("0509999999", dana, null)).toBeUndefined();
  });
});

describe("taking an order back", () => {
  it("goes to approved only when the money is here", () => {
    expect(restoredStatus({ refund_due: 100, refunded_at: null })).toBe("approved");
    expect(restoredStatus({ refund_due: 100, refunded_at: "x", approved_by: "a" })).toBe("pending_payment");
    expect(restoredStatus({ payment_method: "bit" })).toBe("pending_payment");
    expect(restoredStatus({ payment_method: "cash", delivery_type: "pickup" })).toBe("approved");
  });
  it("a closed week is past", () => {
    const opened = new Date("2026-12-25T15:00:00Z");
    expect(isPastOrder({ created_at: "2026-12-24T10:00:00Z" }, "2027-01-01", opened)).toBe(true);
    expect(isPastOrder({ created_at: "2026-12-26T10:00:00Z" }, "2027-01-01", opened)).toBe(false);
    expect(isPastOrder({ created_at: "2026-12-24T10:00:00Z", for_friday: "2027-01-01" }, "2027-01-01", opened)).toBe(false);
  });
});
