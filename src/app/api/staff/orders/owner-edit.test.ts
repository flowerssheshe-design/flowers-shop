// The owner changes everything in an order, and chooses the orders manager.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { createFakeAdmin } from "@/test/fake-admin";
import { fridayOfWeek } from "@/lib/staff/order-week";
import { currentBusinessWeek } from "@/lib/staff/week";
import { DEFAULTS } from "@/lib/useSystemSettings.types";
import { PATCH as EDIT } from "./[id]/edit/route";
import { PATCH as ACT } from "./[id]/route";
import { PATCH as TEAM } from "../team/[id]/route";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/staff/guard", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/storeMode", () => ({ getStoreMode: vi.fn().mockResolvedValue("live"), isRealtimeMode: () => true }));
vi.mock("@/lib/staff/work/friday-server", () => ({ settleAfterOrder: vi.fn() }));
vi.mock("@/lib/staff/ops/http", async (load) => ({ ...(await load<object>()), notConfigured: () => null }));
vi.mock("@/lib/settings-server", async () => {
  const { DEFAULTS: d } = await import("@/lib/useSystemSettings.types");
  return { getServerSettings: vi.fn(async () => ({ ...d })), invalidateServerSettings: vi.fn() };
});

const U = (n: number) => `${n}1111111-1111-4111-8111-111111111111`;
const [ORDER, ROSE, SUN, STALL, OWNER, DANA, NOA] = [1, 2, 3, 4, 5, 6, 7].map(U);
let db: ReturnType<typeof createFakeAdmin>;
const order = () => db.tables.orders[0];
const live = (id: string) => db.tables.inventory.find((r) => r.product_id === id)!.live_stock_count;

function as(role: string) {
  vi.mocked(requireStaff).mockResolvedValue({ ok: true, session: { employee: { id: OWNER, full_name: "אני", role, roles: [role], work_types: [] } } } as never);
}
const req = (method: string, body: unknown) => new Request("http://localhost/x", { method, body: JSON.stringify(body) });
const edit = async (body: unknown) => (await EDIT(req("PATCH", body), { params: Promise.resolve({ id: ORDER }) })).status;
const act = async (action: string) => (await ACT(req("PATCH", { action }), { params: Promise.resolve({ id: ORDER }) })).status;

beforeEach(() => {
  as("owner");
  db = createFakeAdmin({
    orders: [
      {
        id: ORDER, status: "approved", order_type: "live", customer_name: "רות", customer_phone: "0501234567", items: [{ productId: ROSE, title: "ורדים", qty: 2, price: 45 }],
        total_amount: 90, delivery_fee: 0, delivery_type: "pickup", fulfillment_type: "pickup", delivery_address: null, payment_method: "bit", pickup_stall_id: STALL,
        inventory_deducted: true, stall_stock_deducted: false, for_friday: fridayOfWeek(currentBusinessWeek(DEFAULTS as never).weekStart), approved_by: OWNER, refund_due: null, refunded_at: null, created_at: new Date().toISOString(),
      },
    ],
    products: [{ id: ROSE, title: "ורדים", price_standard: 50 }, { id: SUN, title: "חמניות", price_standard: 60 }],
    inventory: [{ product_id: ROSE, live_stock_count: 5 }, { product_id: SUN, live_stock_count: 1 }],
    stalls: [{ id: STALL, name: "מרכז", is_active: true, is_pickup_point: true, is_delivery_point: true, sort_order: 1 }],
    employees: [
      { id: OWNER, full_name: "בעלים", phone: "0501111111", role: "owner", roles: ["owner"], work_types: [], is_active: true },
      { id: DANA, full_name: "דנה", phone: "0502222222", role: "worker", roles: [], work_types: ["stall_seller"], is_active: true },
      { id: NOA, full_name: "נועה", phone: "0503333333", role: "ops_manager", roles: ["ops_manager", "customer_manager"], work_types: [], is_active: true },
    ],
    system_settings: [], tracking_links: [], stall_inventory: [], business_weeks: [], stall_plan: [],
  });
  vi.mocked(createAdminClient).mockReturnValue(db as never);
});

describe("an owner edits an order", () => {
  it("name, price and payment, and nothing else moves", async () => {
    expect(await edit({ customer_name: "רותי" })).toBe(200);
    expect(await edit({ total_amount: 70 })).toBe(200);
    expect(await edit({ payment_method: "cash" })).toBe(200);
    expect(await edit({ notes: "ליד הדלת" })).toBe(200);
    expect(order()).toMatchObject({ customer_name: "רותי", total_amount: 70, payment_method: "cash", notes: "ליד הדלת", inventory_deducted: true, pickup_stall_id: STALL });
    expect(live(ROSE)).toBe(5);
  });

  it("a bouquet is added at today's price and taken from the stock; undo gives it and the price back", async () => {
    await edit({ total_amount: 70 });
    expect(await edit({ items: [{ productId: ROSE, qty: 1 }, { productId: SUN, qty: 1 }] })).toBe(200);
    expect(order().total_amount).toBe(105);
    expect([live(ROSE), live(SUN)]).toEqual([6, 0]);
    expect(await edit({ items: [{ productId: ROSE, qty: 2 }], total_amount: 70 })).toBe(200);
    expect(order().total_amount).toBe(70);
    expect([live(ROSE), live(SUN)]).toEqual([5, 1]);
  });

  it("more than there is: refused, and the order stays as it was", async () => {
    expect(await edit({ items: [{ productId: SUN, qty: 2 }] })).toBe(409);
    expect(order()).toMatchObject({ total_amount: 90, inventory_deducted: true });
    expect([live(ROSE), live(SUN)]).toEqual([5, 1]);
  });

  it("to a delivery with an address, and back", async () => {
    expect(await edit({ fulfillment: "delivery" })).toBe(400);
    expect(await edit({ fulfillment: "delivery", delivery_address: "הרצל 1" })).toBe(200);
    expect(order()).toMatchObject({ fulfillment_type: "delivery", delivery_address: "הרצל 1", total_amount: 90 + Number(DEFAULTS.delivery_fee) });
    expect(await edit({ fulfillment: "pickup", pickup_stall_id: STALL })).toBe(200);
    expect(order()).toMatchObject({ fulfillment_type: "pickup", delivery_fee: 0, total_amount: 90 });
  });

  it("a finished order too; a cancelled one only its details", async () => {
    order().status = "completed";
    expect(await edit({ items: [{ productId: ROSE, qty: 1 }] })).toBe(200);
    expect(live(ROSE)).toBe(6);
    order().status = "cancelled";
    expect(await edit({ total_amount: 1 })).toBe(409);
    expect(await edit({ customer_phone: "0507654321" })).toBe(200);
  });

  it("the orders manager doesn't change prices or finished orders", async () => {
    as("customer_manager");
    expect(await edit({ total_amount: 1 })).toBe(403);
    expect(await edit({ customer_name: "רותי" })).toBe(200);
    order().status = "completed";
    expect(await edit({ customer_name: "רות" })).toBe(409);
    expect(await act("reopen")).toBe(403);
  });
});

describe("an owner takes an order back", () => {
  it("cancelled by mistake: paid again and its bouquets are held again", async () => {
    expect(await act("cancel")).toBe(200);
    expect(order()).toMatchObject({ status: "cancelled", refund_due: 90, inventory_deducted: false });
    expect(live(ROSE)).toBe(7);
    expect(await act("restore")).toBe(200);
    expect(order()).toMatchObject({ status: "approved", refund_due: null, inventory_deducted: true });
    expect(live(ROSE)).toBe(5);
  });

  it("not when the bouquets were sold meanwhile, nor after its week closed", async () => {
    await act("cancel");
    db.tables.inventory[0].live_stock_count = 1;
    expect(await act("restore")).toBe(409);
    expect(order().status).toBe("cancelled");
    order().for_friday = "2020-01-03";
    db.tables.inventory[0].live_stock_count = 9;
    expect(await act("restore")).toBe(409);
  });

  it("marked as done by mistake", async () => {
    expect(await act("complete")).toBe(200);
    expect(await act("reopen")).toBe(200);
    expect(order()).toMatchObject({ status: "approved", inventory_deducted: true });
    expect(live(ROSE)).toBe(5);
  });
});

describe("choosing the orders manager, in the worker's form", () => {
  const roles = (id: string) => db.tables.employees.find((e) => e.id === id)!.roles;
  const phone = () => db.tables.system_settings.find((r) => r.key === "order_approval_phone")?.value;
  const save = async (id: string, body: unknown) => (await TEAM(req("PATCH", body), { params: Promise.resolve({ id }) })).status;

  it("a worker gets the role and the customers' messages; the one before loses only this role", async () => {
    expect(await save(DANA, { roles: ["customer_manager"] })).toBe(200);
    expect([roles(DANA), roles(NOA), phone()]).toEqual([["customer_manager"], ["ops_manager"], "0502222222"]);
  });
  it("an owner can hold it too", async () => {
    expect(await save(OWNER, { roles: ["owner", "customer_manager"] })).toBe(200);
    expect([roles(OWNER), roles(NOA), phone()]).toEqual([["owner", "customer_manager"], ["ops_manager"], "0501111111"]);
  });
  it("another worker's edit changes nothing here", async () => {
    expect(await save(DANA, { full_name: "דנה כהן" })).toBe(200);
    expect([roles(NOA), phone()]).toEqual([["ops_manager", "customer_manager"], undefined]);
  });
  it("only owners give it", async () => {
    as("ops_manager");
    expect(await save(DANA, { roles: ["customer_manager"] })).toBe(403);
  });
});
