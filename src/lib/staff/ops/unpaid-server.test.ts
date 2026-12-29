import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendPushToEmployees } from "@/lib/staff/marketing/push";
import { runUnpaidReminder } from "./unpaid-server";

vi.mock("@/lib/staff/marketing/push", () => ({ sendPushToEmployees: vi.fn().mockResolvedValue(2), pushConfigured: () => true }));
vi.mock("@/lib/staff/work/new-order-push", () => ({ orderApproverIds: vi.fn().mockResolvedValue(["owner-1"]) }));

const now = new Date("2026-12-27T10:00:00Z"); // Sunday, 12:00 in Israel
let saved: unknown;
let touchedOrders: boolean;

function admin(orders: Record<string, unknown>[], last: string | null) {
  return {
    from: (table: string) =>
      table === "orders"
        ? {
            select: () => ({ eq: () => ({ gte: () => ({ limit: () => Promise.resolve({ data: orders, error: null }) }) }) }),
            update: () => ((touchedOrders = true), {}),
          }
        : {
            select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: last ? { value: last } : null }) }) }),
            upsert: (row: { value: unknown }) => ((saved = row.value), Promise.resolve({ error: null })),
          },
  } as never;
}
const late = { status: "pending_payment", payment_method: "bit", created_at: "2026-12-27T05:00:00Z", for_friday: "2027-01-01" };

describe("runUnpaidReminder", () => {
  beforeEach(() => {
    saved = undefined;
    touchedOrders = false;
    vi.mocked(sendPushToEmployees).mockClear();
  });
  it("tells the managers once a day and never changes an order", async () => {
    const fresh = { ...late, created_at: "2026-12-27T09:30:00Z" };
    expect(await runUnpaidReminder(admin([late, fresh], null), now)).toEqual({ waiting: 1, sent: 2 });
    expect(saved).toBe("2026-12-27");
    expect(touchedOrders).toBe(false);
    await runUnpaidReminder(admin([late], "2026-12-27"), now);
    expect(sendPushToEmployees).toHaveBeenCalledTimes(1);
  });
  it("nothing waiting: nothing sent, and a later run today can still remind", async () => {
    expect(await runUnpaidReminder(admin([], null), now)).toEqual({ waiting: 0, sent: 0 });
    expect(sendPushToEmployees).not.toHaveBeenCalled();
    expect(saved).toBeUndefined();
  });
});
