import { describe, it, expect, vi, beforeEach } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getServerSettings } from "@/lib/settings-server";
import { getStoreMode } from "@/lib/storeMode";
import { DEFAULTS } from "@/lib/useSystemSettings.types";
import { currentBusinessWeek, addDays } from "@/lib/staff/week";
import { fridayOfWeek, resetOrderFridayProbe } from "@/lib/staff/order-week";
import { POST } from "@/app/api/orders/route";

// Ordering for a later Friday (stock plan §5.1, migration 058).

vi.mock("@/lib/auth", () => ({ getUserOrderStats: vi.fn() }));
vi.mock("@/lib/settings-server", () => ({ getServerSettings: vi.fn() }));
vi.mock("@/lib/storeMode", () => ({
  getStoreMode: vi.fn(),
  isRealtimeMode: (m: string) => m === "realtime",
}));

const ROSE = "11111111-1111-4111-8111-111111111111";

let inserted: Record<string, unknown>[];
let rpc: ReturnType<typeof vi.fn>;
let migrated: boolean;

function makeAdmin() {
  return {
    from: (table: string) => {
      if (table === "products") {
        return {
          select: () => ({
            in: () =>
              Promise.resolve({
                data: [{ id: ROSE, title: "זר ורדים", price_standard: 100, image_url: null, is_active: true }],
                error: null,
              }),
          }),
        };
      }
      if (table === "orders") {
        return {
          // The migration 058 probe.
          select: () => ({
            limit: () => Promise.resolve(migrated ? { data: [], error: null } : { data: null, error: { message: "column orders.for_friday does not exist" } }),
          }),
          insert: (row: Record<string, unknown>) => {
            inserted.push(row);
            return { select: () => ({ single: () => Promise.resolve({ data: { id: "order-1", ...row }, error: null }) }) };
          },
          update: () => ({ eq: () => Promise.resolve({ error: null }) }),
          delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
        };
      }
      return { update: () => ({ eq: () => Promise.resolve({ error: null }) }) };
    },
    rpc,
  };
}

function request(forFriday?: string) {
  return new Request("http://localhost/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer_name: "ישראל ישראלי",
      customer_phone: "0501234567",
      items: [{ productId: ROSE, title: "זר ורדים", qty: 1, price: 100 }],
      total_amount: 100,
      delivery_type: "pickup",
      delivery_fee: 0,
      is_member: false,
      payment_method: "bit",
      ...(forFriday ? { for_friday: forFriday } : {}),
    }),
  });
}

const thisFriday = () => fridayOfWeek(currentBusinessWeek({ ...DEFAULTS } as never).weekStart);

describe("POST /api/orders: which Friday", () => {
  beforeEach(() => {
    inserted = [];
    migrated = true;
    resetOrderFridayProbe();
    rpc = vi.fn().mockResolvedValue({ data: 5, error: null });
    vi.mocked(createAdminClient).mockImplementation(() => makeAdmin() as never);
    vi.mocked(getServerSettings).mockResolvedValue({ ...DEFAULTS });
    vi.mocked(createClient).mockResolvedValue({
      auth: { getUser: () => Promise.resolve({ data: { user: null } }) },
    } as never);
  });

  it("an order for next Friday is a pre-order with no stock taken, even in live sale", async () => {
    vi.mocked(getStoreMode).mockResolvedValue("realtime");
    const next = addDays(thisFriday(), 7);
    const res = await POST(request(next));
    expect(res.status).toBe(201);
    expect(inserted[0]).toMatchObject({ for_friday: next, order_type: "preorder" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("without a Friday it is for this Friday (pre-order phase)", async () => {
    vi.mocked(getStoreMode).mockResolvedValue("preorder");
    const res = await POST(request());
    expect(res.status).toBe(201);
    expect(inserted[0].for_friday).toBe(thisFriday());
  });

  it("refuses a Friday more than 3 weeks ahead", async () => {
    vi.mocked(getStoreMode).mockResolvedValue("preorder");
    const res = await POST(request(addDays(thisFriday(), 28)));
    expect(res.status).toBe(400);
    expect(inserted).toHaveLength(0);
  });

  it("before migration 058 a later Friday is refused and nothing is saved", async () => {
    migrated = false;
    vi.mocked(getStoreMode).mockResolvedValue("preorder");
    const res = await POST(request(addDays(thisFriday(), 7)));
    expect(res.status).toBe(409);
    expect(inserted).toHaveLength(0);
  });
});
