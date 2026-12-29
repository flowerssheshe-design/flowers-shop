import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { PATCH } from "./route";

vi.mock("@/lib/staff/guard", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/storeMode", () => ({ getStoreMode: vi.fn().mockResolvedValue("preorder"), isRealtimeMode: () => false }));
vi.mock("@/lib/staff/ops/stall-split-server", () => ({ returnOrderStock: vi.fn(), takeOrderStock: vi.fn() }));
vi.mock("@/lib/staff/ops/http", async (load) => ({ ...(await load<object>()), notConfigured: () => null }));

const ID = "11111111-1111-4111-8111-111111111111";
let saved: Record<string, unknown> | null;

function setup(status: string, me: { role: string; roles: string[] }) {
  saved = null;
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, session: { employee: { id: "me", full_name: "אני", work_types: [], ...me } } } as never);
  const before = { id: ID, status, items: [], payment_method: "bit", total_amount: 100 };
  vi.mocked(createAdminClient).mockReturnValue({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: before, error: null }) }) }),
      update: (patch: Record<string, unknown>) => {
        saved = patch;
        return { eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: { ...before, ...patch }, error: null }) }) }) }) };
      },
    }),
  } as never);
}
const run = async (action: string) =>
  (await PATCH(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify({ action }) }), { params: Promise.resolve({ id: ID }) })).status;

const ops = { role: "ops_manager", roles: ["ops_manager"] };
const chosen = { role: "customer_manager", roles: ["customer_manager"] };
const owner = { role: "owner", roles: ["owner"] };

describe("PATCH /api/staff/orders/[id]: who approves", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("the ops manager can't approve, undo an approval, or complete an unpaid order", async () => {
    for (const [status, action] of [["pending_payment", "approve"], ["approved", "unapprove"], ["pending_payment", "complete"]]) {
      setup(status, ops);
      expect(await run(action), `${status} ${action}`).toBe(403);
      expect(saved).toBeNull();
    }
  });

  it("the ops manager still completes an approved order and cancels", async () => {
    setup("approved", ops);
    expect(await run("complete")).toBe(200);
    // Completing is not approving: they are not written down as the approver.
    expect(saved).toEqual({ status: "completed" });
    setup("pending_payment", ops);
    expect(await run("cancel")).toBe(200);
  });

  it("owners and whoever was chosen approve", async () => {
    for (const me of [owner, chosen, { role: "marketing", roles: ["marketing"] }, { role: "ops_manager", roles: ["ops_manager", "customer_manager"] }]) {
      setup("pending_payment", me);
      expect(await run("approve")).toBe(200);
      expect(saved).toMatchObject({ status: "approved", approved_by: "me" });
      setup("approved", me);
      expect(await run("unapprove")).toBe(200);
      expect(saved).toMatchObject({ status: "pending_payment", approved_by: null });
    }
  });
});
