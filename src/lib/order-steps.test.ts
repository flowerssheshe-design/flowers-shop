import { describe, expect, it } from "vitest";
import { orderSteps } from "./order-steps";

const none = { paid: false, sent: false };
const done = (...a: Parameters<typeof orderSteps>) => orderSteps(...a).map((s) => s.done);

describe("orderSteps", () => {
  it("Bit: each step turns green when the customer did it", () => {
    expect(done("pending_payment", "bit", none)).toEqual([true, false, false]);
    expect(done("pending_payment", "bit", { paid: true, sent: false })).toEqual([true, true, false]);
    expect(done("pending_payment", "bit", { paid: false, sent: true })).toEqual([true, true, true]);
  });
  it("only the shop's approval is called approved", () => {
    expect(orderSteps("pending_payment", "bit", { paid: true, sent: true })[2].label).toBe("אסמכתה");
    expect(orderSteps("approved", "bit", none)[2]).toEqual({ label: "אושרה", done: true, active: false });
    expect(done("approved", "bit", none)).toEqual([true, true, true]);
  });
  it("cash is sent, approved, and paid at pickup", () => {
    expect(done("pending_payment", "cash", { paid: false, sent: true })).toEqual([true, true, false]);
    expect(done("approved", "cash", none)).toEqual([true, true, false]);
    expect(done("completed", "cash", none)).toEqual([true, true, true]);
  });
  it("a cancelled order says so", () => {
    expect(orderSteps("cancelled", "bit", none).map((s) => s.label)).toEqual(["הזמנה", "בוטלה"]);
  });
});
