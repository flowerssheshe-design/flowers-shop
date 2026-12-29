import "server-only";
import { createStallProduct } from "./new-product";
import { inOrderWeek } from "@/lib/staff/order-week";
import type { ServerSettings } from "@/lib/settings-server";
import { israelDate, type BusinessWeek } from "@/lib/staff/week";
import { normalizeItems, orderHoldsStock } from "@/lib/staff/ops/orders";
import {
  cutStallsForShortage,
  loadStallSplit,
  lockStalls,
  returnOrderStock,
  splitPayload,
  stallsLocked,
  takeOrderStock,
  undoStallMoves,
} from "@/lib/staff/ops/stall-split-server";
import type { OrderItem } from "@/lib/staff/ops/types";
import { countedOn, moveReceived, NEED_ORDER_SENT, orderSent } from "./arrivals-server";
import { fridayOf, loadClosingPage, saveClosing, withDropSync } from "./closing-server";
import { loadDayPlans } from "./day-plan-server";
import { dayPhase, dayStart, isPaidAhead, withFloats, joinNote, replaceIn, splitMissing, spreadDay, takeOff, type LeftTo, type MissingOrder, orderState, type DeskOrder } from "./friday";
import { weekOrdersRange } from "./ranges";
import type { Admin } from "./server";

// The ops manager's Friday (owner's plan, 2026-12-28). What is stored: the
// count itself goes to the supplier order's lines and the stock, as before.
// When customers' orders hold bouquets that didn't come, the stock can't go
// down to what was counted until those orders are taken care of: what was
// really counted waits here, and the stock follows as each order is handled.

const STATE_KEY = "friday_ops";

export type FridayState = {
  friday: string;
  /** What was counted, per bouquet (only the ones the manager wrote). */
  counted: Record<string, number>;
  arrivalsDoneAt: string | null;
  splitDoneAt: string | null;
  /** How many orders were taken care of (no names here). */
  handled: number;
};

const empty = (friday: string): FridayState => ({ friday, counted: {}, arrivalsDoneAt: null, splitDoneAt: null, handled: 0 });

type StateRow = { value?: Partial<FridayState>; updated_at?: string | null } | null;

function parseState(row: StateRow, friday: string): FridayState {
  const v = row?.value;
  // Last Friday's notes are not this Friday's.
  if (!v || typeof v !== "object" || v.friday !== friday) return empty(friday);
  return {
    friday,
    counted: v.counted && typeof v.counted === "object" ? v.counted : {},
    arrivalsDoneAt: v.arrivalsDoneAt ?? null,
    splitDoneAt: v.splitDoneAt ?? null,
    handled: Number(v.handled) || 0,
  };
}

async function readState(admin: Admin): Promise<StateRow> {
  const { data, error } = await admin.from("system_settings").select("value, updated_at").eq("key", STATE_KEY).maybeSingle();
  if (error) throw new Error(`friday state: ${error.message}`);
  return data as StateRow;
}

export async function loadFridayState(admin: Admin, friday: string): Promise<FridayState> {
  return parseState(await readState(admin), friday);
}

/** Two saves at the same moment (two bouquets counted quickly) both stay: the one that read an old state reads again. */
async function changeState(admin: Admin, friday: string, change: (s: FridayState) => FridayState): Promise<void> {
  for (let i = 0; i < 8; i++) {
    const row = await readState(admin);
    const next = { value: change(parseState(row, friday)), updated_at: new Date().toISOString() };
    // The stamp must move, also when two writes share a millisecond.
    if (row?.updated_at && new Date(row.updated_at).getTime() >= Date.parse(next.updated_at)) {
      next.updated_at = new Date(new Date(row.updated_at).getTime() + 1).toISOString();
    }
    if (!row) {
      const { error } = await admin.from("system_settings").insert({ key: STATE_KEY, ...next });
      if (!error) return;
      if (error.code !== "23505") throw new Error(`friday state save: ${error.message}`);
      continue;
    }
    const q = admin.from("system_settings").update(next).eq("key", STATE_KEY);
    const { data, error } = await (row.updated_at ? q.eq("updated_at", row.updated_at) : q.is("updated_at", null)).select("key");
    if (error) throw new Error(`friday state save: ${error.message}`);
    if (data?.length) return;
  }
  throw new Error("friday state save: busy");
}

type Fail = { ok: false; error: string; status: number };

/**
 * Brings the stock to what was counted, as far as customers' orders allow.
 * Safe to run again at any time. Returns how many are still missing for orders.
 */
export async function settleCount(admin: Admin, week: BusinessWeek, productId: string): Promise<{ ok: true; short: number } | Fail> {
  const friday = fridayOf(week);
  for (let i = 0; i < 4; i++) {
    const want = (await loadFridayState(admin, friday)).counted[productId];
    if (want === undefined) return { ok: true, short: 0 };
    const res = await settleTo(admin, week, productId, want);
    // Counted again meanwhile: go on to the newest number.
    if (!res.ok || (await loadFridayState(admin, friday)).counted[productId] === want) return res;
  }
  return BUSY;
}

const BUSY: Fail = { ok: false, error: "המלאי משתנה עכשיו. נסו שוב בעוד רגע.", status: 409 };

async function settleTo(admin: Admin, week: BusinessWeek, productId: string, want: number): Promise<{ ok: true; short: number } | Fail> {
  return withDropSync(admin, fridayOf(week), [productId], async (): Promise<{ ok: true; short: number } | Fail> => {
    let target = want;
    for (let i = 0; i < 4; i++) {
      const res = await moveReceived(admin, week.weekStart, productId, target);
      if (res.ok) return { ok: true, short: Math.max(0, target - want) };
      if (res.reason === "failed") {
        console.error("settle count:", res.message);
        return { ok: false, error: "השמירה נכשלה. נסו שוב.", status: 500 };
      }
      // Orders hold the rest: take off what is free now.
      const next = Math.min(res.before, Math.max(want, res.before - res.free));
      if (next === res.before) return { ok: true, short: Math.max(0, res.before - want) };
      target = next;
    }
    return BUSY;
  });
}

/**
 * Orders changed on the orders page (cancelled, deleted, edited): their bouquets
 * may be ones that never came, so the stock goes back to what was counted. Does
 * nothing for a bouquet nobody counted. Never throws: the order itself is saved.
 */
export async function settleAfterOrder(admin: Admin, week: BusinessWeek, productIds: string[]): Promise<void> {
  try {
    const { counted } = await loadFridayState(admin, fridayOf(week));
    const ids = Array.from(new Set(productIds)).filter((id) => counted[id] !== undefined);
    for (const id of ids) await settleCount(admin, week, id);
    if (ids.length > 0) await lockWhenReady(admin, week);
  } catch (e) {
    console.error("settle after order:", e);
  }
}

/** The manager counted a bouquet. Saved as typed, also when customers' orders still wait for it. */
export async function countArrival(admin: Admin, week: BusinessWeek, productId: string, qty: number): Promise<{ ok: true; short: number } | Fail> {
  if (!(await orderSent(admin, week.weekStart))) return { ok: false, error: NEED_ORDER_SENT, status: 409 };
  await changeState(admin, fridayOf(week), (s) => ({ ...s, counted: { ...s.counted, [productId]: qty } }));
  return settleCount(admin, week, productId);
}

/**
 * Something came that is not in the system at all: a new bouquet with its price
 * for the customer, and how many came. It is sold at the stalls only; the owner
 * writes what it cost, and decides about the website.
 */
export async function addArrival(admin: Admin, week: BusinessWeek, v: { title: string; price: number; qty: number }): Promise<{ ok: true; product_id: string } | Fail> {
  if (!(await orderSent(admin, week.weekStart))) return { ok: false, error: NEED_ORDER_SENT, status: 409 };
  const { data, error } = await admin.from("products").select("id, title").eq("is_active", true);
  if (error) throw new Error(`products: ${error.message}`);
  if ((data ?? []).some((p) => String(p.title).trim() === v.title)) {
    return { ok: false, error: `"${v.title}" כבר קיים. בוחרים אותו ב"הגיע זר אחר".`, status: 409 };
  }
  const made = await createStallProduct(admin, { title: v.title, price: v.price, cost: 0 });
  if (!made.ok) return made;
  const counted = await countArrival(admin, week, made.product.id, v.qty);
  return counted.ok ? { ok: true, product_id: made.product.id } : counted;
}

/** A count written elsewhere (the stock page, after the stock moved): only an existing note here follows it. */
export async function noteCount(admin: Admin, week: BusinessWeek, productId: string, qty: number): Promise<void> {
  const friday = fridayOf(week);
  if ((await loadFridayState(admin, friday)).counted[productId] === undefined) return;
  await changeState(admin, friday, (s) => ({ ...s, counted: { ...s.counted, [productId]: qty } }));
}

/** Bouquets customers ordered and that didn't come: what was counted against what the stock still counts on. */
export async function loadShortages(admin: Admin, week: BusinessWeek, state: FridayState): Promise<Record<string, number>> {
  const ids = Object.keys(state.counted);
  if (ids.length === 0) return {};
  const { data, error } = await admin.from("supplier_order_lines").select("*").eq("week_start", week.weekStart).in("product_id", ids);
  if (error) throw new Error(`shortages: ${error.message}`);
  const lines = new Map((data ?? []).map((l) => [String(l.product_id), l]));
  const out: Record<string, number> = {};
  for (const id of ids) {
    const short = countedOn(lines.get(id) ?? null) - state.counted[id];
    if (short > 0) out[id] = short;
  }
  return out;
}

/**
 * Counting is done and every order is taken care of: the split becomes real
 * numbers at the stalls. Until then a shortage just makes the plan smaller.
 */
export async function lockWhenReady(admin: Admin, week: BusinessWeek, now: Date = new Date()): Promise<boolean> {
  const friday = fridayOf(week);
  if (israelDate(now) !== friday) return false;
  const state = await loadFridayState(admin, friday);
  if (!state.arrivalsDoneAt) return false;
  if (Object.keys(await loadShortages(admin, week, state)).length > 0) return false;
  return lockStalls(admin, now);
}

/** "סיימתי לספור" / "החלוקה מוכנה", or taking either back. Taking back changes no stock. */
export async function markStep(admin: Admin, week: BusinessWeek, step: "arrivals" | "split", done: boolean, employeeId: string): Promise<void> {
  const friday = fridayOf(week);
  const at = done ? new Date().toISOString() : null;
  await changeState(admin, friday, (s) => (step === "arrivals" ? { ...s, arrivalsDoneAt: at } : { ...s, splitDoneAt: at }));
  if (step === "split") {
    if (done) await lockStalls(admin);
    return;
  }
  // The same mark the other screens read (migration 061; without it this page still works).
  await admin.from("stall_day_marks").delete().eq("work_date", friday).eq("kind", "supplier_checked").is("stall_id", null);
  if (done) {
    await admin.from("stall_day_marks").insert({ work_date: friday, stall_id: null, kind: "supplier_checked", employee_id: employeeId });
    await lockWhenReady(admin, week);
  }
}

// ---------- Orders whose bouquet didn't come ----------

const OPEN = ["pending_payment", "approved"];
type Row = Record<string, unknown>;

/** This week's open customer orders, as the "can't be filled" step needs them. */
async function openOrders(
  admin: Admin,
  settings: ServerSettings,
  week: BusinessWeek,
  sent: boolean,
): Promise<{ order: Omit<MissingOrder, "qty">; stallId: string | null }[]> {
  const { data, error } = await inOrderWeek(
    admin,
    admin.from("orders").select("*").in("status", OPEN).neq("order_type", "stall").order("created_at", { ascending: true }),
    weekOrdersRange(week, settings),
    week.weekStart,
  );
  if (error) throw new Error(`open orders: ${error.message}`);
  return ((data ?? []) as Row[]).map((o) => ({
    stallId: o.pickup_stall_id ? String(o.pickup_stall_id) : null,
    order: {
      id: String(o.id),
      customer_name: String(o.customer_name ?? ""),
      customer_phone: String(o.customer_phone ?? ""),
      created_at: String(o.created_at ?? ""),
      status: String(o.status),
      payment_method: (o.payment_method as string | null) ?? null,
      total_amount: Number(o.total_amount) || 0,
      items: normalizeItems(o.items),
      delivery: (o.fulfillment_type ?? o.delivery_type) === "delivery",
      stall_name: null,
      holds: orderHoldsStock({ inventory_deducted: o.inventory_deducted === true, order_type: String(o.order_type) }, sent),
    },
  }));
}

/** All of this week's customer orders and where each one is now, for "the stalls now". */
async function deskOrders(admin: Admin, settings: ServerSettings, week: BusinessWeek): Promise<DeskOrder[]> {
  const { data, error } = await inOrderWeek(
    admin,
    admin.from("orders").select("*").in("status", [...OPEN, "completed"]).neq("order_type", "stall").order("created_at", { ascending: true }),
    weekOrdersRange(week, settings),
    week.weekStart,
  );
  if (error) throw new Error(`desk orders: ${error.message}`);
  return ((data ?? []) as Row[]).map((o) => {
    const delivery = (o.fulfillment_type ?? o.delivery_type) === "delivery";
    return {
      id: String(o.id),
      stall_id: o.pickup_stall_id ? String(o.pickup_stall_id) : null,
      customer_name: String(o.customer_name ?? ""),
      customer_phone: String(o.customer_phone ?? ""),
      items: normalizeItems(o.items).map((i) => ({ title: i.title, qty: i.qty })),
      delivery,
      state: orderState({ status: String(o.status), delivery, courier_took_at: o.courier_took_at }),
      address: delivery ? String(o.delivery_address ?? "").trim() || null : null,
      notes: String(o.notes ?? "").trim() || null,
      collect: o.payment_method === "cash" ? Number(o.total_amount) || 0 : 0,
    };
  });
}

export type FixInput = {
  orderId: string;
  /** The bouquet that didn't come. */
  productId: string;
  /** How many of it the manager saw in the order: a second tap finds another number and changes nothing. */
  had: number;
  /** How many of them are taken care of now. */
  qty: number;
  action: "refund" | "swap";
  /** For a swap: the bouquet the customer gets instead. */
  toId?: string;
};

/**
 * One order whose bouquet didn't come: the money was given back, or another
 * bouquet instead. Always the manager's tap, never by itself. The order is
 * taken first (only while the bouquet is still in it), so a repeated tap finds
 * it done: stock and money move once. The order's payment is never approved here.
 */
export async function fixMissing(
  admin: Admin,
  week: BusinessWeek,
  v: FixInput,
): Promise<{ ok: true; already: boolean; refund: number | null; short: number } | Fail> {
  const friday = fridayOf(week);
  const { data, error } = await admin.from("orders").select("*").eq("id", v.orderId).maybeSingle();
  if (error) return { ok: false, error: "לא הצלחנו לטעון את ההזמנה", status: 500 };
  if (!data) return { ok: false, error: "ההזמנה לא נמצאה", status: 404 };
  const o = data as Row;
  if (o.order_type === "stall") return { ok: false, error: "מכירה בדוכן מטפלים ממסך הדוכן.", status: 409 };
  const raw = (Array.isArray(o.items) ? o.items : []) as OrderItem[];
  const mine = raw.filter((it) => String(it.productId) === v.productId);
  const have = mine.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const done = async () => {
    const s = await settleCount(admin, week, v.productId);
    return { ok: true as const, already: true, refund: null, short: s.ok ? s.short : 0 };
  };
  if (String(o.status) === "cancelled" || have === 0) return done();
  if (!OPEN.includes(String(o.status))) return { ok: false, error: "ההזמנה כבר נמסרה. רעננו את הדף.", status: 409 };
  if (have !== v.had) return have < v.had ? done() : { ok: false, error: "ההזמנה השתנתה בינתיים. רעננו ונסו שוב.", status: 409 };
  if (v.qty < 1 || v.qty > have) return { ok: false, error: "הכמות לא מתאימה להזמנה. רעננו ונסו שוב.", status: 400 };

  const sent = await orderSent(admin, week.weekStart);
  const holds = orderHoldsStock({ inventory_deducted: o.inventory_deducted === true, order_type: String(o.order_type) }, sent);
  const stallId = (o.pickup_stall_id as string | null | undefined) ?? null;
  const fromStall = o.stall_stock_deducted === true;
  const locked = await stallsLocked(admin);

  let title = "";
  if (v.action === "swap") {
    if (!v.toId || v.toId === v.productId) return { ok: false, error: "בחרו זר אחר", status: 400 };
    const { data: prod } = await admin.from("products").select("id, title").eq("id", v.toId).maybeSingle();
    if (!prod) return { ok: false, error: "הזר שבחרתם לא נמצא", status: 404 };
    title = String(prod.title);
  }

  const touched = v.toId ? [v.productId, v.toId] : [v.productId];
  const res = await withDropSync(admin, friday, touched, async (): Promise<{ ok: true; refund: number | null } | Fail> => {
    // The new bouquet is taken first: not enough of it, and nothing changes.
    let cut: { stall_id: string; product_id: string; delta: number }[] = [];
    let tookFromStall = false;
    if (v.action === "swap" && holds) {
      if (!fromStall) {
        const c = await cutStallsForShortage(admin, v.toId!, v.qty);
        if (!c.ok) return { ok: false, error: `אין מספיק "${title}". בחרו זר אחר.`, status: 409 };
        cut = c.moves;
      }
      const took = await takeOrderStock(admin, [{ productId: v.toId!, qty: v.qty, title }], fromStall ? stallId : null);
      if (!took.ok) {
        await undoStallMoves(admin, cut);
        return { ok: false, error: `אין מספיק "${title}"${fromStall ? " בדוכן של ההזמנה" : ""}. בחרו זר אחר.`, status: 409 };
      }
      tookFromStall = took.stallDeducted;
    }

    const missing = String(mine[0]?.title ?? "זר");
    const update: Row = {};
    let refund: number | null = null;
    const note = (line: string) => [String(o.notes ?? "").trim(), line].filter(Boolean).join(" · ");
    if (v.action === "swap") {
      update.items = replaceIn(raw, v.productId, v.qty, { id: v.toId!, title });
      update.notes = note(`${title} במקום ${missing} (${v.qty})`);
      // As with any swap: from now on the order itself says it holds its bouquets.
      if (holds) update.inventory_deducted = true;
    } else {
      const off = takeOff({ items: raw, total_amount: Number(o.total_amount) || 0 }, v.productId, v.qty);
      const paid = isPaidAhead({ status: String(o.status), payment_method: (o.payment_method as string | null) ?? null });
      refund = paid && off.amount > 0 ? off.amount : null;
      if (off.whole) {
        update.status = "cancelled";
        update.inventory_deducted = false;
        if (fromStall) update.stall_stock_deducted = false;
        if (refund !== null) {
          update.refund_due = refund;
          update.refunded_at = new Date().toISOString();
        }
      } else {
        update.items = off.items;
        update.total_amount = off.total;
        update.notes = note(refund !== null ? `לא הגיע ${missing} (${v.qty}), הוחזרו ₪${refund}` : `לא הגיע ${missing} (${v.qty}), ירד מהמחיר`);
        if (holds) update.inventory_deducted = true;
      }
    }

    const saved = await admin
      .from("orders")
      .update(update)
      .eq("id", v.orderId)
      .eq("status", String(o.status))
      // Only while the order is exactly as it was read, so two changes at once never undo each other.
      .eq("items", JSON.stringify(raw))
      .eq("total_amount", o.total_amount as number)
      .select("id")
      .maybeSingle();
    if (saved.error || !saved.data) {
      if (v.action === "swap" && holds) {
        await returnOrderStock(admin, [{ productId: v.toId!, qty: v.qty }], { pickupStallId: stallId, stallDeducted: tookFromStall });
        await undoStallMoves(admin, cut);
      }
      if (saved.error && /refund_due|refunded_at/.test(saved.error.message)) {
        return { ok: false, error: "צריך להריץ את מיגרציה 050 כדי לסמן החזר כסף.", status: 409 };
      }
      if (saved.error) console.error("fix missing:", saved.error.message);
      return { ok: false, error: "ההזמנה השתנתה בינתיים. רעננו ונסו שוב.", status: 409 };
    }
    if (holds) await returnOrderStock(admin, [{ productId: v.productId, qty: v.qty }], { pickupStallId: stallId, stallDeducted: fromStall });
    // After the split was locked, an order that waits at its stall is part of that
    // stall's list: the missing bouquet leaves the list, the new one joins it.
    if (holds && locked && stallId && !fromStall) {
      await shiftList(admin, stallId, v.productId, -v.qty);
      if (v.action === "swap") await shiftList(admin, stallId, v.toId!, v.qty);
    }
    return { ok: true, refund };
  });
  if (!res.ok) return res;

  await changeState(admin, friday, (s) => ({ ...s, handled: s.handled + 1 }));
  const settled = await settleCount(admin, week, v.productId);
  await lockWhenReady(admin, week);
  return { ok: true, already: false, refund: res.refund, short: settled.ok ? settled.short : 0 };
}

/** What a stall gets in all (its list), without touching what it can sell. */
async function shiftList(admin: Admin, stallId: string, productId: string, delta: number): Promise<void> {
  const { data } = await admin.from("stall_inventory").select("initial_stock").eq("stall_id", stallId).eq("product_id", productId).maybeSingle();
  if (data) {
    await admin
      .from("stall_inventory")
      .update({ initial_stock: Math.max(0, (Number(data.initial_stock) || 0) + delta) })
      .eq("stall_id", stallId)
      .eq("product_id", productId);
  } else if (delta > 0) {
    await admin.from("stall_inventory").insert({ stall_id: stallId, product_id: productId, stock: 0, initial_stock: delta });
  }
}

// ---------- The end of the day ----------

/**
 * "אישור הסיכום": the day's totals (what is left, the cash) go back to the
 * stalls, and a stall still marked open is closed. Approving again corrects it.
 * What each seller counted stays as they wrote it.
 */
export async function closeDay(
  admin: Admin,
  settings: ServerSettings,
  week: BusinessWeek,
  v: { left: Record<string, number>; cash: number | null; to: LeftTo | null; note: string; employeeId: string },
): Promise<{ ok: true } | Fail> {
  const [page, { plans }] = await Promise.all([loadClosingPage(admin, settings, week), loadDayPlans(admin, fridayOf(week))]);
  if (page.stalls.length === 0) return { ok: false, error: "אין דוכנים פעילים", status: 409 };
  const day = dayStart(page.stalls, withFloats(page.seller, plans));
  // No cash sent: each stall keeps what its seller counted (or its sales, when nobody did).
  const perStall = spreadDay(day, v.left, v.cash ?? day.cash);
  // Always a text: a gap at one stall that the others make up needs no explanation.
  const note = joinNote(v.to, v.note) || "נסגר יחד לכל הדוכנים";
  for (const s of page.stalls) {
    const res = await saveClosing(admin, page, s.stall.id, {
      donated: perStall[s.stall.id].left,
      cash_counted: perStall[s.stall.id].cash,
      gap_note: note,
      employeeId: v.employeeId,
    });
    if (!res.ok) return { ok: false, error: res.error, status: res.status };
  }
  const { error } = await admin.from("stalls").update({ is_open: false }).eq("is_active", true).eq("is_open", true);
  if (error) console.error("close day stalls:", error.message);
  return { ok: true };
}

// ---------- The whole page ----------

export type Desk = Awaited<ReturnType<typeof loadDesk>>;

/** Everything on the ops manager's Friday page, in one read. Reading never changes anything. */
export async function loadDesk(admin: Admin, settings: ServerSettings, week: BusinessWeek, now: Date = new Date()) {
  const friday = fridayOf(week);
  const today = israelDate(now);
  const split = await loadStallSplit(admin, { now });
  const [closing, state, linesRes, dayPlans, stallsRes, shiftsRes, marksRes, customerOrders, courierRes] = await Promise.all([
    loadClosingPage(admin, settings, week, split),
    loadFridayState(admin, friday),
    admin.from("supplier_order_lines").select("*").eq("week_start", week.weekStart),
    loadDayPlans(admin, friday),
    admin.from("stalls").select("id, is_open").eq("is_active", true),
    admin
      .from("shifts")
      .select("stall_id, start_time, employees!shifts_employee_id_fkey(full_name, phone)")
      .eq("work_date", friday)
      .eq("shift_type", "stall")
      .order("start_time", { ascending: true }),
    admin.from("stall_day_marks").select("kind").eq("work_date", friday).eq("kind", "supplier_checked"),
    deskOrders(admin, settings, week),
    admin
      .from("week_assignments")
      .select("employee_id, employees!week_assignments_employee_id_fkey(full_name, phone)")
      .eq("week_start", week.weekStart)
      .eq("assignment", "courier"),
  ]);
  if (linesRes.error) throw new Error(`desk lines: ${linesRes.error.message}`);

  const titleOf = new Map(closing.products.map((p) => [p.id, p.title]));
  const lines = ((linesRes.data ?? []) as { product_id: string; final_qty?: number; received_qty?: number | null }[])
    .map((l) => {
      const id = String(l.product_id);
      const counted = state.counted[id];
      const stockAt = countedOn(l);
      return {
        product_id: id,
        title: titleOf.get(id) ?? "זר",
        ordered: Number(l.final_qty) || 0,
        /** What to show in the field: what was counted, else what was written before, else what was ordered. */
        qty: counted ?? stockAt,
        /** Missing for customers' orders. */
        short: counted === undefined ? 0 : Math.max(0, stockAt - counted),
      };
    })
    .filter((l) => l.ordered > 0 || l.qty > 0 || state.counted[l.product_id] !== undefined)
    .sort((a, b) => a.title.localeCompare(b.title, "he"));

  const names = new Map(closing.stalls.map((s) => [s.stall.id, s.stall.name]));
  const short = lines.filter((l) => l.short > 0);
  const orders = short.length > 0 ? await openOrders(admin, settings, week, split.supplierOrdered) : [];
  const missing = short.map((l) => {
    const withIt: MissingOrder[] = orders
      .map(({ order, stallId }) => ({
        ...order,
        stall_name: stallId ? names.get(stallId) ?? null : null,
        qty: order.items.filter((it) => it.productId === l.product_id).reduce((n, it) => n + it.qty, 0),
      }))
      .filter((o) => o.qty > 0);
    return { product_id: l.product_id, title: l.title, short: l.short, ...splitMissing(withIt, l.short) };
  });

  const sellers: Record<string, { name: string; phone: string | null }[]> = {};
  for (const s of (shiftsRes.data ?? []) as unknown as { stall_id: string | null; employees: { full_name: string; phone: string | null } | null }[]) {
    if (s.stall_id && s.employees) (sellers[String(s.stall_id)] ??= []).push({ name: s.employees.full_name, phone: s.employees.phone });
  }
  // Without the name the page still works, so a failed read isn't an error.
  const courier = ((courierRes.data ?? []) as unknown as { employees: { full_name: string; phone: string | null } | null }[])[0]?.employees ?? null;
  const openNow = new Map((stallsRes.data ?? []).map((s) => [String(s.id), s.is_open === true]));

  return {
    friday,
    today,
    phase: dayPhase(friday, today),
    supplierOrdered: split.supplierOrdered,
    arrivals: {
      done: state.arrivalsDoneAt !== null || (marksRes.data ?? []).length > 0,
      lines,
      /** Every bouquet of the shop, for "another one came". */
      products: split.products.map((p) => ({ id: p.id, title: p.title })),
    },
    missing,
    handled: state.handled,
    split: { ...splitPayload(split), done: state.splitDoneAt !== null },
    planReady: dayPlans.ready,
    orders: customerOrders,
    /** Who takes the deliveries this week (null = nobody chosen yet). */
    courier: courier ? { name: courier.full_name, phone: courier.phone } : null,
    stalls: closing.stalls.map((s) => ({
      id: s.stall.id,
      name: s.stall.name,
      sellers: sellers[s.stall.id] ?? [],
      brought: s.dropped !== null,
      is_open: openNow.get(s.stall.id) === true,
      opened_at: closing.opened[s.stall.id]?.at ?? null,
      closed_at: closing.seller[s.stall.id]?.at ?? null,
      cash_float: dayPlans.plans[s.stall.id]?.cash_float ?? null,
      closes_at: dayPlans.plans[s.stall.id]?.closes_at ?? null,
    })),
    closing: { stalls: closing.stalls, seller: withFloats(closing.seller, dayPlans.plans), digital: closing.digital, ready: closing.ready },
  };
}
