// A whole Friday on a small in-memory database, with the real server code: what
// came, orders that can't be filled, the split, the driver, a seller, the end of
// the day. After every step each bouquet is counted: none twice, none lost.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { createFakeAdmin, type Row, type Tables } from "@/test/fake-admin";
import { DEFAULTS } from "@/lib/useSystemSettings.types";
import { currentBusinessWeek } from "@/lib/staff/week";
import { resetOrderFridayProbe } from "@/lib/staff/order-week";
import { applyStallMoves, loadStallSplit } from "@/lib/staff/ops/stall-split-server";
import type { ServerSettings } from "@/lib/settings-server";
import { addArrival, closeDay, countArrival, fixMissing, loadDesk, loadFridayState, markStep, settleAfterOrder } from "./friday-server";
import { adjustDropsForMoves, markDelivered, undoDrop } from "./closing-server";
import { dayStart, resumeAmounts } from "./friday";
import { returnOrderStock } from "@/lib/staff/ops/stall-split-server";
import { moveReceived } from "./arrivals-server";
import { stallTakeUpTo, type Admin } from "./server";

const FRI = "2026-12-25";
const WEEK = "2026-12-20";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ROSE, SUN, LILY] = [uuid(1), uuid(2), uuid(3)];
const [A, B] = [uuid(11), uuid(12)];
const ME = uuid(21);
const TITLES: Record<string, string> = { [ROSE]: "ורדים", [SUN]: "חמניות", [LILY]: "ליליות" };
const PRICE: Record<string, number> = { [ROSE]: 50, [SUN]: 40, [LILY]: 60 };

let db: ReturnType<typeof createFakeAdmin>;
let admin: Admin;
const settings = { ...DEFAULTS } as unknown as ServerSettings;
const week = () => currentBusinessWeek(settings, new Date());

const order = (id: number, items: [string, number][], over: Row = {}): Row => ({
  id: uuid(id),
  customer_name: `לקוח ${id}`,
  customer_phone: "0501234567",
  created_at: `2026-12-2${id % 10}T09:00:00.000Z`,
  items: items.map(([productId, qty]) => ({ productId, title: TITLES[productId], qty, price: PRICE[productId] })),
  total_amount: items.reduce((s, [p, q]) => s + q * PRICE[p], 0),
  status: "approved",
  payment_method: "bit",
  order_type: "preorder",
  delivery_type: "pickup",
  fulfillment_type: "pickup",
  pickup_stall_id: A,
  inventory_deducted: false,
  stall_stock_deducted: false,
  for_friday: null,
  notes: null,
  refund_due: null,
  refunded_at: null,
  ...over,
});

const ordersOf = () => db.tables.orders;
const held = (pid: string) =>
  ordersOf()
    .filter((o) => o.order_type !== "stall" && o.status !== "cancelled")
    .flatMap((o) => o.items as { productId: string; qty: number }[])
    .filter((i) => i.productId === pid)
    .reduce((s, i) => s + i.qty, 0);
const live = (pid: string) => Number(db.tables.inventory.find((r) => r.product_id === pid)!.live_stock_count);
const line = (pid: string) => db.tables.supplier_order_lines.find((l) => l.product_id === pid);
const countedOn = (pid: string) => Number(line(pid)?.received_qty ?? line(pid)?.final_qty ?? 0);
const stall = (sid: string, pid: string) => db.tables.stall_inventory.find((r) => r.stall_id === sid && r.product_id === pid) ?? { stock: 0, initial_stock: 0 };
const dropped = (sid: string, pid: string) =>
  (db.tables.stall_distributions ?? []).filter((d) => d.stall_id === sid && d.product_id === pid).reduce((s, d) => s + Number(d.qty), 0);
let sold: Record<string, number> = {};

/** Every bouquet the stock counts on is free, in one customer's order, or sold: exactly once. */
function balanced() {
  for (const pid of [ROSE, SUN, LILY]) {
    expect({ pid: TITLES[pid], n: live(pid) + held(pid) + (sold[pid] ?? 0) }).toEqual({ pid: TITLES[pid], n: countedOn(pid) });
    // What the stalls can sell is part of the free stock, never more than it.
    const atStalls = Number(stall(A, pid).stock) + Number(stall(B, pid).stock);
    expect(atStalls).toBeLessThanOrEqual(live(pid));
  }
}
/** What the driver's list says is what the stall was given. */
function listsMatch() {
  for (const sid of [A, B]) {
    if (!(db.tables.stall_distributions ?? []).some((d) => d.stall_id === sid)) continue;
    for (const pid of [ROSE, SUN, LILY]) expect(dropped(sid, pid)).toBe(Number(stall(sid, pid).initial_stock));
  }
}
const locked = () => Boolean(db.tables.business_weeks[0].stalls_locked_at);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${FRI}T06:00:00Z`) });
  resetOrderFridayProbe();
  sold = {};
  const orders = [
    order(1, [[ROSE, 2]]),
    order(2, [[ROSE, 1], [SUN, 1]], { payment_method: "cash", pickup_stall_id: B }),
    // Bought when the site already sold from the stock.
    order(3, [[ROSE, 1]], { order_type: "live", inventory_deducted: true, delivery_type: "delivery", fulfillment_type: "delivery" }),
    // Not approved yet: the ops manager may not approve it.
    order(4, [[ROSE, 1]], { status: "pending_payment" }),
  ];
  const tables: Tables = {
    products: [ROSE, SUN, LILY].map((id, i) => ({ id, title: TITLES[id], is_active: true, sort_order: i })),
    stalls: [A, B].map((id, i) => ({ id, name: `דוכן ${i + 1}`, is_active: true, is_open: false, is_pickup_point: true, is_delivery_point: i === 0, sort_order: i, opened_at: null })),
    business_weeks: [{ week_start: WEEK, supplier_ordered_at: "2026-12-22T10:00:00Z", stalls_locked_at: null, stall_split_mode: "count" }],
    // Ordered 20 roses (5 of them for customers) and 11 sunflowers (1 for a customer).
    supplier_order_lines: [
      { week_start: WEEK, product_id: ROSE, final_qty: 20, received_qty: null },
      { week_start: WEEK, product_id: SUN, final_qty: 11, received_qty: null },
    ],
    inventory: [
      { product_id: ROSE, live_stock_count: 15 },
      { product_id: SUN, live_stock_count: 10 },
      { product_id: LILY, live_stock_count: 0 },
    ],
    stall_plan: [
      { week_start: WEEK, stall_id: A, product_id: ROSE, qty: 10 + 4 },
      { week_start: WEEK, stall_id: B, product_id: ROSE, qty: 5 + 1 },
      { week_start: WEEK, stall_id: A, product_id: SUN, qty: 5 },
      { week_start: WEEK, stall_id: B, product_id: SUN, qty: 5 + 1 },
    ],
    stall_inventory: [],
    stall_distributions: [],
    stall_counts: [],
    stall_closings: [],
    stall_day_marks: [],
    stall_transfers: [],
    stall_day_plan: [],
    shifts: [],
    system_settings: [],
    orders,
  };
  db = createFakeAdmin(tables);
  admin = db as unknown as Admin;
  vi.mocked(createAdminClient).mockReturnValue(admin);
});
afterEach(() => {
  vi.useRealTimers();
});

const desk = () => loadDesk(admin, settings, week());
const deskOrder = async (id: number) => (await desk()).missing.flatMap((m) => [...m.call, ...m.rest]).find((o) => o.id === uuid(id));

describe("a Friday where everything came", () => {
  it("counting, the split, the driver, the seller: no bouquet moves twice", async () => {
    balanced();
    await markStep(admin, week(), "arrivals", true, ME);
    expect(locked()).toBe(true);
    expect(stall(A, ROSE)).toMatchObject({ stock: 10, initial_stock: 14 });
    expect(stall(B, SUN)).toMatchObject({ stock: 5, initial_stock: 6 });
    balanced();

    // The driver's mark writes the list and moves nothing; a second tap changes nothing.
    const stock = JSON.stringify([db.tables.inventory, db.tables.stall_inventory]);
    expect(await markDelivered(admin, { stallId: A, friday: FRI, employeeId: ME })).toEqual({ saved: true, already: false });
    expect(await markDelivered(admin, { stallId: A, friday: FRI, employeeId: ME })).toEqual({ saved: true, already: true });
    expect(JSON.stringify([db.tables.inventory, db.tables.stall_inventory])).toBe(stock);
    listsMatch();
    // Taken back and marked again: still nothing moved.
    await undoDrop(admin, { stallId: A, friday: FRI, employeeId: ME });
    expect(dropped(A, ROSE)).toBe(0);
    await markDelivered(admin, { stallId: A, friday: FRI, employeeId: ME });
    expect(JSON.stringify([db.tables.inventory, db.tables.stall_inventory])).toBe(stock);
    listsMatch();
  });

  it("the driver and the seller marking the stall at the same moment write its list once", async () => {
    await markStep(admin, week(), "arrivals", true, ME);
    await Promise.all([markDelivered(admin, { stallId: A, friday: FRI, employeeId: ME }), markDelivered(admin, { stallId: A, friday: FRI, employeeId: ME })]);
    listsMatch();
    balanced();
  });

  it("a driver who comes before the count still gives the stall its list", async () => {
    await markDelivered(admin, { stallId: B, friday: FRI, employeeId: ME });
    expect(locked()).toBe(true);
    listsMatch();
    balanced();
    // Then the count finds fewer: it comes off the stalls, and their lists follow.
    expect(await countArrival(admin, week(), SUN, 8)).toEqual({ ok: true, short: 0 });
    listsMatch();
    balanced();
  });
});

describe("counting", () => {
  it("fewer came, no customer hurt: only the free ones go down; counting again corrects it", async () => {
    expect(await countArrival(admin, week(), ROSE, 12)).toEqual({ ok: true, short: 0 });
    expect(live(ROSE)).toBe(7);
    balanced();
    await countArrival(admin, week(), ROSE, 12);
    expect(live(ROSE)).toBe(7);
    await countArrival(admin, week(), ROSE, 20);
    expect(live(ROSE)).toBe(15);
    balanced();
  });

  it("a bouquet nobody ordered came: it joins the stock and waits to be split", async () => {
    await countArrival(admin, week(), LILY, 6);
    expect(live(LILY)).toBe(6);
    await markStep(admin, week(), "arrivals", true, ME);
    const p = (await desk()).split.products.find((x) => x.id === LILY)!;
    expect(p.undistributed).toBe(6);
    balanced();
  });

  it("the same count sent twice at the same moment moves the stock once", async () => {
    await Promise.all([countArrival(admin, week(), ROSE, 12), countArrival(admin, week(), ROSE, 12)]);
    expect(live(ROSE)).toBe(7);
    balanced();
  });

  it("two bouquets counted at the same moment are both kept", async () => {
    await Promise.all([countArrival(admin, week(), ROSE, 19), countArrival(admin, week(), SUN, 9)]);
    expect((await loadFridayState(admin, FRI)).counted).toEqual({ [ROSE]: 19, [SUN]: 9 });
    balanced();
  });

  it("not before the supplier order was sent", async () => {
    db.tables.business_weeks[0].supplier_ordered_at = null;
    expect(await countArrival(admin, week(), ROSE, 12)).toMatchObject({ ok: false, status: 409 });
    expect(live(ROSE)).toBe(15);
  });

  it("orders hold bouquets: the real count is kept, the stock goes down as far as it can", async () => {
    expect(await countArrival(admin, week(), ROSE, 3)).toEqual({ ok: true, short: 2 });
    expect(live(ROSE)).toBe(0);
    expect(countedOn(ROSE)).toBe(5);
    balanced();
    const d = await desk();
    expect(d.arrivals.lines.find((l) => l.product_id === ROSE)).toMatchObject({ qty: 3, short: 2 });
    // The latest to order are the ones to call, just enough of them.
    expect(d.missing).toHaveLength(1);
    expect(d.missing[0]).toMatchObject({ product_id: ROSE, short: 2 });
    expect(d.missing[0].call.map((o) => o.id)).toEqual([uuid(4), uuid(3)]);
    expect(d.missing[0].rest).toHaveLength(2);
    // The split waits for them.
    await markStep(admin, week(), "arrivals", true, ME);
    expect(locked()).toBe(false);
  });

  it("a failed stock change leaves the line as it was", async () => {
    const rpc = db.rpc;
    admin = { ...db, rpc: async (n: string, a: Row) => (n === "increment_inventory" ? { data: null, error: { message: "down" } } : rpc(n, a)) } as unknown as Admin;
    expect(await moveReceived(admin, WEEK, ROSE, 25)).toMatchObject({ ok: false, reason: "failed" });
    expect(line(ROSE)!.received_qty).toBeNull();
    balanced();
  });
});

describe("orders that can't be filled", () => {
  beforeEach(async () => {
    await countArrival(admin, week(), ROSE, 3);
    await markStep(admin, week(), "arrivals", true, ME);
  });

  it("money returned: the order goes, the refund is written, the stock settles, then the split is set", async () => {
    const o = (await deskOrder(3))!;
    const res = await fixMissing(admin, week(), { orderId: o.id, productId: ROSE, had: 1, qty: 1, action: "refund" });
    expect(res).toEqual({ ok: true, already: false, refund: 50, short: 1 });
    const row = ordersOf().find((x) => x.id === uuid(3))!;
    expect(row).toMatchObject({ status: "cancelled", refund_due: 50 });
    expect(row.refunded_at).toBeTruthy();
    expect(locked()).toBe(false);
    balanced();

    // The same tap again: nothing moves.
    const before = JSON.stringify(db.tables);
    expect(await fixMissing(admin, week(), { orderId: o.id, productId: ROSE, had: 1, qty: 1, action: "refund" })).toMatchObject({ ok: true, already: true });
    expect(JSON.stringify(db.tables)).toBe(before);

    // Not paid yet: nothing to return, and nothing is approved.
    expect(await fixMissing(admin, week(), { orderId: uuid(4), productId: ROSE, had: 1, qty: 1, action: "refund" })).toEqual({ ok: true, already: false, refund: null, short: 0 });
    expect(ordersOf().find((x) => x.id === uuid(4))).toMatchObject({ status: "cancelled", refund_due: null });
    expect(countedOn(ROSE)).toBe(3);
    expect(locked()).toBe(true);
    expect((await desk()).missing).toEqual([]);
    balanced();
  });

  it("only one of the bouquets is missing: the rest of the order stays, with a smaller total", async () => {
    await fixMissing(admin, week(), { orderId: uuid(1), productId: ROSE, had: 2, qty: 1, action: "refund" });
    expect(ordersOf().find((x) => x.id === uuid(1))).toMatchObject({ status: "approved", total_amount: 50, refund_due: null, items: [{ productId: ROSE, qty: 1 }] });
    balanced();
  });

  it("another bouquet instead: same price, same payment status, the stock follows both", async () => {
    const res = await fixMissing(admin, week(), { orderId: uuid(4), productId: ROSE, had: 1, qty: 1, action: "swap", toId: SUN });
    expect(res).toEqual({ ok: true, already: false, refund: null, short: 1 });
    const row = ordersOf().find((x) => x.id === uuid(4))!;
    expect(row).toMatchObject({ status: "pending_payment", total_amount: 50, items: [{ productId: SUN, title: "חמניות", qty: 1, price: 50 }] });
    expect(live(SUN)).toBe(9);
    balanced();
    // Again: harmless.
    expect(await fixMissing(admin, week(), { orderId: uuid(4), productId: ROSE, had: 1, qty: 1, action: "swap", toId: SUN })).toMatchObject({ already: true });
    expect(live(SUN)).toBe(9);
    balanced();
  });

  it("two taps at the same moment: only one of them counts", async () => {
    const tap = () => fixMissing(admin, week(), { orderId: uuid(4), productId: ROSE, had: 1, qty: 1, action: "swap", toId: SUN });
    const res = await Promise.all([tap(), tap()]);
    expect(res.filter((r) => r.ok && !r.already)).toHaveLength(1);
    expect(live(SUN)).toBe(9);
    balanced();
  });

  it("an order changed by someone else in the same moment is not written over", async () => {
    const from = admin.from.bind(admin);
    const row = ordersOf().find((x) => x.id === uuid(1))!;
    let reads = 0;
    // Right after the order is read, its price is changed on the orders page.
    admin = { ...db, from: (t: string) => (t === "orders" && ++reads === 2 && (row.total_amount = 999), from(t)) } as unknown as Admin;
    expect(await fixMissing(admin, week(), { orderId: uuid(1), productId: ROSE, had: 2, qty: 1, action: "refund" })).toMatchObject({ ok: false, status: 409 });
    expect(row).toMatchObject({ total_amount: 999, items: [{ productId: ROSE, qty: 2 }] });
  });

  it("an order cancelled on the orders page: its bouquet that never came is not sold", async () => {
    for (const id of [3, 4]) {
      const o = ordersOf().find((x) => x.id === uuid(id))!;
      o.status = "cancelled";
      await returnOrderStock(admin, [{ productId: ROSE, qty: 1 }], { pickupStallId: A, stallDeducted: false });
      await settleAfterOrder(admin, week(), [ROSE]);
      balanced();
    }
    expect(live(ROSE)).toBe(0);
    expect(countedOn(ROSE)).toBe(3);
    expect(locked()).toBe(true);
    // A bouquet nobody counted: nothing to do.
    const before = JSON.stringify(db.tables);
    await settleAfterOrder(admin, week(), [LILY]);
    expect(JSON.stringify(db.tables)).toBe(before);
  });

  it("no such bouquet left: nothing changes", async () => {
    const before = JSON.stringify(db.tables);
    expect(await fixMissing(admin, week(), { orderId: uuid(4), productId: ROSE, had: 1, qty: 1, action: "swap", toId: LILY })).toMatchObject({ ok: false, status: 409 });
    expect(JSON.stringify(db.tables.orders)).toBe(JSON.stringify(JSON.parse(before).orders));
    balanced();
  });

  it("a stall sale can't be changed from here", async () => {
    ordersOf().push(order(9, [[ROSE, 1]], { order_type: "stall", status: "completed" }));
    expect(await fixMissing(admin, week(), { orderId: uuid(9), productId: ROSE, had: 1, qty: 1, action: "refund" })).toMatchObject({ ok: false, status: 409 });
  });
});

describe("after the split was set and the driver was at the stalls", () => {
  beforeEach(async () => {
    await markStep(admin, week(), "arrivals", true, ME);
    await markDelivered(admin, { stallId: A, friday: FRI, employeeId: ME });
    await markDelivered(admin, { stallId: B, friday: FRI, employeeId: ME });
  });

  it("the count is fixed late: stalls, orders and lists stay together", async () => {
    expect(await countArrival(admin, week(), ROSE, 3)).toEqual({ ok: true, short: 2 });
    balanced();
    listsMatch();
    await fixMissing(admin, week(), { orderId: uuid(4), productId: ROSE, had: 1, qty: 1, action: "swap", toId: SUN });
    balanced();
    listsMatch();
    await fixMissing(admin, week(), { orderId: uuid(3), productId: ROSE, had: 1, qty: 1, action: "refund" });
    expect(countedOn(ROSE)).toBe(3);
    balanced();
    listsMatch();
  });

  it("an order made after the split (taken from its stall) is fixed at that stall", async () => {
    // A customer bought 2 sunflowers from stall A.
    await stallTakeUpTo(admin, A, SUN, 2);
    db.tables.inventory.find((r) => r.product_id === SUN)!.live_stock_count = live(SUN) - 2;
    ordersOf().push(order(5, [[SUN, 2]], { order_type: "live", inventory_deducted: true, stall_stock_deducted: true }));
    balanced();
    await fixMissing(admin, week(), { orderId: uuid(5), productId: SUN, had: 2, qty: 2, action: "swap", toId: ROSE });
    expect(stall(A, SUN).stock).toBe(5);
    expect(stall(A, ROSE).stock).toBe(8);
    balanced();
    listsMatch();
  });

  it("a change in the split moves bouquets between stalls only", async () => {
    const moves = [
      { stall_id: A, product_id: ROSE, delta: -3 },
      { stall_id: B, product_id: ROSE, delta: 3 },
    ];
    expect((await applyStallMoves(admin, moves)).ok).toBe(true);
    await adjustDropsForMoves(admin, FRI, moves);
    expect(live(ROSE)).toBe(15);
    balanced();
    listsMatch();
  });

  it("the end of the day: totals approved, split back to the stalls, open stalls closed", async () => {
    // Stall 1 sells 12 roses: 10 of its own and 2 beyond its list.
    const took = await stallTakeUpTo(admin, A, ROSE, 12);
    expect(took).toBe(10);
    db.tables.inventory.find((r) => r.product_id === ROSE)!.live_stock_count = live(ROSE) - 12;
    // The two beyond the list came from the other stall's part of the general stock.
    sold[ROSE] = 12;
    ordersOf().push(order(6, [[ROSE, 12]], { order_type: "stall", status: "completed", payment_method: "cash", total_amount: 600, stall_id: A, pickup_stall_id: null, created_at: `${FRI}T08:00:00.000Z` }));
    db.tables.stalls.forEach((s) => (s.is_open = true));
    db.tables.stall_counts.push(
      { work_date: FRI, stall_id: A, kind: "open", counts: {}, cash_counted: 100, created_at: `${FRI}T07:00:00Z` },
      { work_date: FRI, stall_id: A, kind: "close", counts: { [ROSE]: 0, [SUN]: 5 }, cash_counted: 690, created_at: `${FRI}T12:05:00Z` },
    );
    const before = JSON.stringify(db.tables.stall_counts);
    const d = await desk();
    expect(d.stalls[0]).toMatchObject({ brought: true, is_open: true, closed_at: `${FRI}T12:05:00Z` });
    const res = await closeDay(admin, settings, week(), { left: { [ROSE]: 5, [SUN]: 9 }, cash: null, to: "needy", note: "", employeeId: ME });
    expect(res).toEqual({ ok: true });
    const saved = db.tables.stall_closings;
    expect(saved).toHaveLength(2);
    const donated = (pid: string) => saved.flatMap((s) => s.lines as { product_id: string; donated: number }[]).filter((l) => l.product_id === pid).reduce((n, l) => n + l.donated, 0);
    expect(donated(ROSE)).toBe(5);
    expect(donated(SUN)).toBe(9);
    expect(saved.reduce((n, s) => n + Number(s.cash_counted), 0)).toBe(590); // 690 in the till, 100 of it the morning's change
    expect(saved[0].gap_note).toBe("הזרים שנשארו: למשפחות נזקקות");
    // What the seller counted stays as it was written, and everyone is closed.
    expect(JSON.stringify(db.tables.stall_counts)).toBe(before);
    expect(db.tables.stalls.every((s) => s.is_open === false)).toBe(true);
    // Approving again corrects it, no second closing.
    await closeDay(admin, settings, week(), { left: { [ROSE]: 4, [SUN]: 9 }, cash: 600, to: "workers", note: "", employeeId: ME });
    expect(db.tables.stall_closings).toHaveLength(2);
    expect(donated(ROSE)).toBe(5 - 1);
  });
});

describe("before migrations 061 and 064", () => {
  it("counting and the page still work", async () => {
    db = createFakeAdmin(db.tables, { missing: ["stall_day_plan", "stall_counts", "stall_day_marks"] });
    admin = db as unknown as Admin;
    vi.mocked(createAdminClient).mockReturnValue(admin);
    db.tables.shifts.push({ stall_id: A, work_date: FRI, shift_type: "stall", start_time: "08:00:00", end_time: "14:00:00", employees: { full_name: "שירה", phone: null } });
    await countArrival(admin, week(), ROSE, 19);
    await markStep(admin, week(), "arrivals", true, ME);
    const d = await desk();
    expect(d.planReady).toBe(false);
    expect(d.arrivals.done).toBe(true);
    // The closing time comes from the seller's shift.
    expect(d.stalls[0].closes_at).toBe("14:00");
    expect(locked()).toBe(true);
    balanced();
  });
});

it("a new bouquet that came: in the stock once, at the stalls only, and never twice", async () => {
  const made = await addArrival(admin, week(), { title: "גרברות", price: 45, qty: 6 });
  if (!made.ok) throw new Error(made.error);
  expect(db.tables.products.find((p) => p.id === made.product_id)).toMatchObject({ price_standard: 45, show_on_site: false, is_active: true });
  expect(live(made.product_id)).toBe(6);
  expect((await desk()).arrivals.lines.find((l) => l.product_id === made.product_id)).toMatchObject({ title: "גרברות", ordered: 0, qty: 6 });
  expect(await addArrival(admin, week(), { title: "גרברות", price: 45, qty: 6 })).toMatchObject({ ok: false, status: 409 });
  expect(live(made.product_id)).toBe(6);
});

it("the page knows where every customer order is", async () => {
  const [one, two, three] = db.tables.orders.filter((o) => o.order_type !== "stall");
  Object.assign(one, { status: "completed" });
  Object.assign(two, { status: "approved", delivery_type: "delivery", fulfillment_type: "delivery", courier_took_at: `${FRI}T09:00:00Z` });
  if (three) Object.assign(three, { status: "pending_payment" });
  const by = Object.fromEntries((await desk()).orders.map((o) => [o.id, o.state]));
  expect(by[String(one.id)]).toBe("done");
  expect(by[String(two.id)]).toBe("courier");
  if (three) expect(by[String(three.id)]).toBe("open");
});

it("the split that is locked is the one that was saved", async () => {
  await markStep(admin, week(), "arrivals", true, ME);
  const s = await loadStallSplit(admin);
  expect(s.split.get(ROSE)?.undistributed).toBe(0);
});

it("a till opened without writing the change: the amount set for the stall comes off", async () => {
  await markStep(admin, week(), "arrivals", true, ME);
  db.tables.stall_day_plan.push({ work_date: FRI, stall_id: A, cash_float: 100, closes_at: null });
  db.tables.stall_counts.push(
    { work_date: FRI, stall_id: A, kind: "open", counts: {}, cash_counted: null, created_at: `${FRI}T07:00:00Z` },
    { work_date: FRI, stall_id: A, kind: "close", counts: {}, cash_counted: 350, created_at: `${FRI}T12:00:00Z` },
  );
  const d = await desk();
  expect(dayStart(d.closing.stalls, d.closing.seller).own[A].cash).toBe(250);
});

it("the answer of a split save was lost, then the numbers were put back: the stalls go back too", () => {
  const at = (n: number) => ({ [ROSE]: { [A]: n } });
  // Seen 10, saved 12 (answer lost), back to 10. It was saved: 2 come off. It was not: nothing.
  expect(resumeAmounts(at(10), at(10), at(12), at(12))).toEqual(at(10));
  expect(resumeAmounts(at(10), at(10), at(10), at(12))).toEqual(at(10));
  expect(resumeAmounts(at(10), at(15), at(12), at(12))).toEqual(at(15));
  expect(resumeAmounts(at(10), at(12), at(12))).toEqual(at(12));
});
