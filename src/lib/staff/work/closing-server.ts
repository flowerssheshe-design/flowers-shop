import "server-only";
import { inOrderWeek } from "@/lib/staff/order-week";
import { addDays, type BusinessWeek } from "@/lib/staff/week";
import type { ServerSettings } from "@/lib/settings-server";
import { dayRange, weekOrdersRange } from "@/lib/staff/work/ranges";
import { loadStallSplit, lockStalls } from "@/lib/staff/ops/stall-split-server";
import {
  addItems,
  closingLines,
  closingTotals,
  dropDeltas,
  expectedCash,
  gapNeedsNote,
  type ClosingLine,
  type Qty,
} from "./closing";
import { stallAdjust, stallTakeUpTo, type Admin } from "./server";

/** The Friday the stalls work in this business week. */
export function fridayOf(week: BusinessWeek): string {
  return addDays(week.weekStart, 5);
}

/** Migration 055 not run yet: the table is missing. */
export function missingTable(err: { message?: string; code?: string } | null | undefined, table: string): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || new RegExp(table).test(err.message ?? "");
}

export const NEED_055 = "צריך להריץ את מיגרציה 055 כדי לשמור העברות וסגירת שישי.";

export type StallDrop = { qty: Qty; at: string; by: string | null };

/** What the driver marked "הורדתי" at each stall on this Friday. */
export async function loadDrops(admin: Admin, friday: string): Promise<Record<string, StallDrop>> {
  const { data, error } = await admin
    .from("stall_distributions")
    .select("stall_id, product_id, qty, created_at, employees(full_name)")
    .eq("work_date", friday);
  if (error) throw new Error(`drops: ${error.message}`);
  const out: Record<string, StallDrop> = {};
  for (const r of (data ?? []) as unknown as {
    stall_id: string;
    product_id: string;
    qty: number;
    created_at: string;
    employees: { full_name: string } | null;
  }[]) {
    const d = (out[String(r.stall_id)] ??= { qty: {}, at: r.created_at, by: r.employees?.full_name ?? null });
    d.qty[String(r.product_id)] = (d.qty[String(r.product_id)] ?? 0) + (Number(r.qty) || 0);
    if (r.created_at > d.at) d.at = r.created_at;
  }
  return out;
}

/** What the split gives each stall (free + customer orders), when nothing was dropped yet. */
export async function plannedByStall(admin: Admin): Promise<{ planned: Record<string, Qty>; reserved: Record<string, Qty> }> {
  const split = await loadStallSplit(admin);
  const planned: Record<string, Qty> = {};
  const reserved: Record<string, Qty> = {};
  if (split.lockedAt) {
    const { data, error } = await admin.from("stall_inventory").select("stall_id, product_id, initial_stock").gt("initial_stock", 0);
    if (error) throw new Error(`planned: ${error.message}`);
    for (const r of data ?? []) ((planned[String(r.stall_id)] ??= {})[String(r.product_id)] = Number(r.initial_stock) || 0);
  }
  for (const [pid, p] of Array.from(split.split.entries())) {
    for (const st of split.stalls) {
      const orders = p.pickups[st.id] ?? 0;
      if (orders > 0) (reserved[st.id] ??= {})[pid] = orders;
      if (!split.lockedAt) {
        const qty = (p.stallFree[st.id] ?? 0) + orders;
        if (qty > 0) (planned[st.id] ??= {})[pid] = qty;
      }
    }
  }
  return { planned, reserved };
}

/**
 * "הורדתי": the driver left these bouquets at the stall. From now on this is
 * the stall's list (instead of locking the split by hand). The first drop of
 * the week locks the split; a second press at the same stall corrects it.
 */
export async function saveDrop(
  admin: Admin,
  opts: { stallId: string; friday: string; employeeId: string; items: Qty },
): Promise<{ moved: number }> {
  await lockStalls(admin); // no-op when already locked
  const [prevRes, invRes] = await Promise.all([
    admin.from("stall_distributions").select("product_id, qty").eq("work_date", opts.friday).eq("stall_id", opts.stallId),
    admin.from("stall_inventory").select("product_id, initial_stock").eq("stall_id", opts.stallId),
  ]);
  if (prevRes.error) throw new Error(`drop prev: ${prevRes.error.message}`);
  if (invRes.error) throw new Error(`drop inv: ${invRes.error.message}`);
  const base: Qty = {};
  if ((prevRes.data ?? []).length > 0) {
    for (const r of prevRes.data ?? []) base[String(r.product_id)] = (base[String(r.product_id)] ?? 0) + (Number(r.qty) || 0);
  } else {
    for (const r of invRes.data ?? []) base[String(r.product_id)] = Number(r.initial_stock) || 0;
  }

  let moved = 0;
  for (const { product_id, delta } of dropDeltas(base, opts.items)) {
    // The stall's stock is what it can still sell; a change at the drop moves it.
    if (delta > 0) {
      if ((await stallAdjust(admin, opts.stallId, product_id, delta)) !== null) moved += delta;
    } else {
      moved -= await stallTakeUpTo(admin, opts.stallId, product_id, -delta);
    }
  }

  const { error: delErr } = await admin.from("stall_distributions").delete().eq("work_date", opts.friday).eq("stall_id", opts.stallId);
  if (delErr) throw new Error(`drop clear: ${delErr.message}`);
  const rows = Object.entries(opts.items)
    .filter(([, q]) => q > 0)
    .map(([product_id, qty]) => ({ stall_id: opts.stallId, product_id, qty, work_date: opts.friday, employee_id: opts.employeeId }));
  if (rows.length > 0) {
    const { error } = await admin.from("stall_distributions").insert(rows);
    if (error) throw new Error(`drop save: ${error.message}`);
  }
  return { moved };
}

/**
 * "ביטול" of "הורדתי" (owner, 2026-12-09): the stall goes back to what the
 * split planned (its stock follows), and the drop is no longer marked.
 */
export async function undoDrop(admin: Admin, opts: { stallId: string; friday: string; employeeId: string }): Promise<void> {
  const { data, error } = await admin.from("stall_inventory").select("product_id, initial_stock").eq("stall_id", opts.stallId);
  if (error) throw new Error(`undo drop inv: ${error.message}`);
  const planned: Qty = {};
  for (const r of data ?? []) planned[String(r.product_id)] = Number(r.initial_stock) || 0;
  await saveDrop(admin, { ...opts, items: planned });
  const { error: delErr } = await admin.from("stall_distributions").delete().eq("work_date", opts.friday).eq("stall_id", opts.stallId);
  if (delErr) throw new Error(`undo drop clear: ${delErr.message}`);
}

export type Transfer = {
  id: string;
  from_stall_id: string;
  to_stall_id: string;
  product_id: string;
  qty: number;
  created_at: string;
};

export async function loadTransfers(admin: Admin, friday: string): Promise<{ rows: Transfer[]; ready: boolean }> {
  const { data, error } = await admin
    .from("stall_transfers")
    .select("id, from_stall_id, to_stall_id, product_id, qty, created_at")
    .eq("work_date", friday)
    .order("created_at", { ascending: true });
  if (error) {
    if (missingTable(error, "stall_transfers")) return { rows: [], ready: false };
    throw new Error(`transfers: ${error.message}`);
  }
  return { rows: (data ?? []) as Transfer[], ready: true };
}

/** "רישום העברה": bouquets moved from one stall to another. Never blocked. */
export async function addTransfer(
  admin: Admin,
  t: { friday: string; from: string; to: string; productId: string; qty: number; employeeId: string },
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const { error } = await admin.from("stall_transfers").insert({
    work_date: t.friday,
    from_stall_id: t.from,
    to_stall_id: t.to,
    product_id: t.productId,
    qty: t.qty,
    employee_id: t.employeeId,
  });
  if (error) {
    if (missingTable(error, "stall_transfers")) return { ok: false, error: NEED_055, status: 409 };
    throw new Error(`transfer: ${error.message}`);
  }
  const took = await stallTakeUpTo(admin, t.from, t.productId, t.qty);
  await stallAdjust(admin, t.to, t.productId, took);
  return { ok: true };
}

export type StallClosing = {
  stall: { id: string; name: string };
  /** The driver pressed "הורדתי" (else "dropped" is the split). */
  dropped: StallDrop | null;
  lines: ClosingLine[];
  totals: ReturnType<typeof closingTotals>;
  needsNote: boolean;
  cashExpected: number;
  saved: { cash_counted: number | null; gap_note: string | null; closed_at: string; donated: Qty } | null;
};

type ClosingRow = {
  stall_id: string;
  lines: { product_id: string; donated: number }[] | null;
  cash_counted: number | null;
  gap_note: string | null;
  closed_at: string;
};

/** The Friday closing page, pre-filled for every active stall. */
export async function loadClosing(
  admin: Admin,
  settings: ServerSettings,
  week: BusinessWeek,
): Promise<{ friday: string; stalls: StallClosing[]; transfers: Transfer[]; ready: boolean; products: { id: string; title: string }[] }> {
  const friday = fridayOf(week);
  const day = dayRange(friday);
  const range = weekOrdersRange(week, settings);
  const [stallsRes, productsRes, salesRes, ordersRes, closingsRes, drops, planned, transfers] = await Promise.all([
    admin.from("stalls").select("id, name").eq("is_active", true).order("sort_order").order("name"),
    admin.from("products").select("id, title").order("sort_order").order("title"),
    admin
      .from("orders")
      .select("stall_id, items, status, total_amount, payment_method, order_type, fulfillment_type")
      .eq("order_type", "stall")
      .gte("created_at", day.from)
      .lt("created_at", day.to),
    inOrderWeek(
      admin,
      admin
        .from("orders")
        .select("pickup_stall_id, items, status, total_amount, payment_method, order_type, fulfillment_type")
        .not("pickup_stall_id", "is", null)
        .neq("order_type", "stall")
        .neq("status", "cancelled"),
      range,
      week.weekStart,
    ),
    admin.from("stall_closings").select("stall_id, lines, cash_counted, gap_note, closed_at").eq("work_date", friday),
    loadDrops(admin, friday),
    plannedByStall(admin),
    loadTransfers(admin, friday),
  ]);
  const err = stallsRes.error ?? productsRes.error ?? salesRes.error ?? ordersRes.error;
  if (err) throw new Error(`closing: ${err.message}`);
  const closingsReady = !missingTable(closingsRes.error, "stall_closings");
  if (closingsRes.error && closingsReady) throw new Error(`closing saved: ${closingsRes.error.message}`);
  const saved = new Map(((closingsRes.data ?? []) as ClosingRow[]).map((r) => [String(r.stall_id), r]));
  const products = (productsRes.data ?? []).map((p) => ({ id: String(p.id), title: String(p.title) }));

  const stalls: StallClosing[] = (stallsRes.data ?? []).map((s) => {
    const id = String(s.id);
    const mySales = (salesRes.data ?? []).filter((o) => String(o.stall_id) === id);
    const myOrders = (ordersRes.data ?? []).filter((o) => String(o.pickup_stall_id) === id);
    const sold: Qty = {};
    for (const o of mySales) if (o.status === "completed") addItems(sold, o.items);
    const orders: Qty = {};
    for (const o of myOrders) addItems(orders, o.items);
    const tin: Qty = {};
    const tout: Qty = {};
    for (const t of transfers.rows) {
      if (t.to_stall_id === id) tin[t.product_id] = (tin[t.product_id] ?? 0) + t.qty;
      if (t.from_stall_id === id) tout[t.product_id] = (tout[t.product_id] ?? 0) + t.qty;
    }
    const drop = drops[id] ?? null;
    const row = saved.get(id);
    const savedDonated: Qty | null = row ? Object.fromEntries((row.lines ?? []).map((l) => [l.product_id, Number(l.donated) || 0])) : null;
    const lines = closingLines({
      products,
      dropped: drop?.qty ?? planned.planned[id] ?? {},
      transfersIn: tin,
      transfersOut: tout,
      sold,
      orders,
      savedDonated,
    });
    return {
      stall: { id, name: String(s.name) },
      dropped: drop,
      lines,
      totals: closingTotals(lines),
      needsNote: gapNeedsNote(lines),
      cashExpected: expectedCash([...mySales, ...myOrders]),
      saved: row
        ? {
            cash_counted: row.cash_counted === null ? null : Number(row.cash_counted),
            gap_note: row.gap_note,
            closed_at: row.closed_at,
            donated: savedDonated ?? {},
          }
        : null,
    };
  });
  return { friday, stalls, transfers: transfers.rows, ready: closingsReady && transfers.ready, products };
}

/**
 * The ops manager may change the split at any time. On Friday, after the
 * driver pressed "הורדתי" at a stall, a change there moves real bouquets: keep
 * that stall's drop list in step, so the closing page shows no false gap.
 */
export async function adjustDropsForMoves(
  admin: Admin,
  friday: string,
  moves: { stall_id: string; product_id: string; delta: number }[],
): Promise<void> {
  const drops = await loadDrops(admin, friday);
  for (const m of moves) {
    const drop = drops[m.stall_id];
    if (!drop || m.delta === 0) continue; // nothing dropped there yet: the list follows the split by itself
    const next = Math.max(0, (drop.qty[m.product_id] ?? 0) + m.delta);
    drop.qty[m.product_id] = next;
    const { error: delErr } = await admin
      .from("stall_distributions")
      .delete()
      .eq("work_date", friday)
      .eq("stall_id", m.stall_id)
      .eq("product_id", m.product_id);
    if (delErr) throw new Error(`drop adjust: ${delErr.message}`);
    if (next > 0) {
      const { error } = await admin
        .from("stall_distributions")
        .insert({ stall_id: m.stall_id, product_id: m.product_id, qty: next, work_date: friday });
      if (error) throw new Error(`drop adjust: ${error.message}`);
    }
  }
}
