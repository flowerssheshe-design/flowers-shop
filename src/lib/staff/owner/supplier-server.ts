import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { addDays, currentBusinessWeek, israelDate, israelTimeToDate, type BusinessWeek } from "@/lib/staff/week";
import { effectivePhase } from "./store-mode";
import { normalizeItems } from "@/lib/staff/ops/orders";
import { weekWindow } from "./week-math";
import { ensureBusinessWeek, loadBusinessWeeks, loadOrders, loadProducts, loadSupplierLines } from "./data";
import {
  buildSupplierWhatsApp,
  computeSupplierLines,
  finalQtyFor,
  liveStockFor,
  preorderQuantities,
  stallForecast,
  orderFixStockDelta,
  supplierStage,
  type SupplierStage,
  type OrderMode,
  type SupplierLine,
} from "./supplier";

type Admin = ReturnType<typeof createAdminClient>;

export type SupplierState = {
  week: BusinessWeek;
  supplierOrderedAt: string | null;
  /** The ops manager sent the list for approval (migration 056). */
  proposedAt: string | null;
  proposedBy: string | null;
  /** Who approved; null with an approval = approved by itself at the supplier-order time. */
  approvedBy: string | null;
  stage: SupplierStage;
  lines: SupplierLine[];
  preorders: Map<string, number>;
  message: string;
};

/** Everything the supplier screen needs for the current week. Creates the week row if missing. */
export async function loadSupplierState(admin: Admin, now: Date = new Date()): Promise<SupplierState> {
  const settings = await getServerSettings();
  const timeWeek = currentBusinessWeek(settings, now);
  await ensureBusinessWeek(admin, timeWeek.weekStart, timeWeek.supplierOrderAt);
  const win = weekWindow(timeWeek, settings);
  const [products, orders, saved, bw, forecast, approval] = await Promise.all([
    loadProducts(admin),
    loadOrders(admin, win.from, win.to),
    loadSupplierLines(admin, [timeWeek.weekStart]),
    loadBusinessWeeks(admin, [timeWeek.weekStart]),
    loadStallForecast(admin, timeWeek.weekStart).catch((e) => {
      console.error("[supplier] forecast:", e);
      return new Map<string, number>();
    }),
    loadApproval(admin, timeWeek.weekStart),
  ]);
  const supplierOrderedAt = bw[0]?.supplier_ordered_at ?? null;
  // "נשלח לספק" moves the week to live sale right away (not only at the fallback time).
  const week = { ...timeWeek, phase: effectivePhase(timeWeek.phase, supplierOrderedAt) };
  const preorders = preorderQuantities(orders);
  const lines = computeSupplierLines(products, preorders, saved, Boolean(supplierOrderedAt), forecast);
  return {
    week,
    supplierOrderedAt,
    ...approval,
    stage: supplierStage(approval.proposedAt, supplierOrderedAt),
    lines,
    preorders,
    message: buildSupplierWhatsApp(lines, week.weekStart, week.weekEnd),
  };
}

/** Who proposed / approved this week's list (empty before migration 056). */
async function loadApproval(admin: Admin, weekStart: string): Promise<{ proposedAt: string | null; proposedBy: string | null; approvedBy: string | null }> {
  const { data, error } = await admin
    .from("business_weeks")
    .select("supplier_proposed_at, proposer:employees!business_weeks_supplier_proposed_by_fkey(full_name), approver:employees!business_weeks_supplier_approved_by_fkey(full_name)")
    .eq("week_start", weekStart)
    .maybeSingle();
  if (error || !data) return { proposedAt: null, proposedBy: null, approvedBy: null };
  const r = data as unknown as {
    supplier_proposed_at: string | null;
    proposer: { full_name: string } | null;
    approver: { full_name: string } | null;
  };
  return { proposedAt: r.supplier_proposed_at ?? null, proposedBy: r.proposer?.full_name ?? null, approvedBy: r.approver?.full_name ?? null };
}

export const NEED_056 = "צריך להריץ את מיגרציה 056 כדי לשלוח רשימה לאישור.";

/** The ops manager sends the list to the owner for approval (it can be updated until approved). */
export async function proposeSupplierOrder(
  admin: Admin,
  lines: SupplierLineInput[] | undefined,
  employeeId: string,
  now: Date = new Date(),
): Promise<{ ok: true; state: SupplierState } | { ok: false; reason: "already" | "migration" }> {
  const state = await loadSupplierState(admin, now);
  if (state.supplierOrderedAt) return { ok: false, reason: "already" };
  if (lines) await saveSupplierLines(admin, state.week.weekStart, lines, state.preorders);
  const { error } = await admin
    .from("business_weeks")
    .update({ supplier_proposed_at: now.toISOString(), supplier_proposed_by: employeeId })
    .eq("week_start", state.week.weekStart)
    .is("supplier_ordered_at", null);
  if (error) {
    if (/supplier_proposed/.test(error.message)) return { ok: false, reason: "migration" };
    throw new Error(`propose: ${error.message}`);
  }
  return { ok: true, state: await loadSupplierState(admin, now) };
}

/**
 * The owner fixes what was really ordered, after the approval. The website
 * stock moves by the difference (not once what arrived was written).
 */
export async function fixOrderedQty(
  admin: Admin,
  fixes: { product_id: string; final_qty: number }[],
  now: Date = new Date(),
): Promise<{ ok: true; state: SupplierState } | { ok: false; error: string }> {
  const state = await loadSupplierState(admin, now);
  if (!state.supplierOrderedAt) return { ok: false, error: "ההזמנה עוד לא אושרה. משנים את הכמויות בטבלה כרגיל." };
  const saved = await loadSupplierLines(admin, [state.week.weekStart]);
  const byId = new Map(saved.map((l) => [l.product_id, l]));
  const at = now.toISOString();
  for (const f of fixes) {
    const line = byId.get(f.product_id);
    const delta = orderFixStockDelta({ final_qty: line?.final_qty ?? 0, received_qty: line?.received_qty ?? null }, f.final_qty);
    if (delta > 0) {
      const { error } = await admin.rpc("increment_inventory", { p_product_id: f.product_id, p_qty: delta });
      if (error) throw new Error(`fix stock: ${error.message}`);
    } else if (delta < 0) {
      const { data: after, error } = await admin.rpc("decrement_inventory", { p_product_id: f.product_id, p_qty: -delta });
      if (error) throw new Error(`fix stock: ${error.message}`);
      if (after === null || after === undefined) {
        const title = state.lines.find((l) => l.product_id === f.product_id)?.title ?? "זר";
        return { ok: false, error: `"${title}": כבר נמכרו באתר יותר ממה שנשאר אחרי ההורדה. בדקו את ההזמנות של הזר הזה.` };
      }
    }
    const res = line
      ? await admin
          .from("supplier_order_lines")
          .update({ final_qty: f.final_qty, updated_at: at })
          .eq("week_start", state.week.weekStart)
          .eq("product_id", f.product_id)
      : await admin.from("supplier_order_lines").insert({
          week_start: state.week.weekStart,
          product_id: f.product_id,
          preorder_qty: state.preorders.get(f.product_id) ?? 0,
          extra_qty: 0,
          final_qty: f.final_qty,
          updated_at: at,
        });
    if (res.error) throw new Error(`fix line: ${res.error.message}`);
  }
  return { ok: true, state: await loadSupplierState(admin, now) };
}

/**
 * "צפי לדוכנים" for this week: from the last 3 weeks. Stall sales count only
 * for weeks closed on the new Friday-closing page (migration 055); until there
 * are enough of them, from what was ordered beyond the pre-orders.
 */
async function loadStallForecast(admin: Admin, weekStart: string): Promise<Map<string, number>> {
  const past = [7, 14, 21].map((d) => addDays(weekStart, -d));
  const fridays = past.map((w) => addDays(w, 5));
  const [pastLines, closings] = await Promise.all([
    loadSupplierLines(admin, past),
    admin.from("stall_closings").select("work_date").in("work_date", fridays),
  ]);
  const cleanFridays = closings.error ? [] : Array.from(new Set((closings.data ?? []).map((r) => String(r.work_date))));
  const cleanWeeks: Map<string, number>[] = [];
  if (cleanFridays.length >= 2) {
    const { data, error } = await admin
      .from("orders")
      .select("items, created_at")
      .eq("order_type", "stall")
      .eq("status", "completed")
      .gte("created_at", israelTimeToDate(past[2], 0).toISOString())
      .lt("created_at", israelTimeToDate(weekStart, 0).toISOString());
    if (error) throw new Error(`forecast sales: ${error.message}`);
    for (const friday of cleanFridays) {
      const m = new Map<string, number>();
      for (const o of data ?? []) {
        if (israelDate(new Date(String(o.created_at))) !== friday) continue;
        for (const it of normalizeItems(o.items)) m.set(it.productId, (m.get(it.productId) ?? 0) + it.qty);
      }
      cleanWeeks.push(m);
    }
  }
  return stallForecast({
    cleanWeeks,
    pastLines: pastLines.filter((l) => Number(l.final_qty) > 0).map((l) => ({
      week_start: l.week_start,
      product_id: l.product_id,
      final_qty: Number(l.final_qty) || 0,
      preorder_qty: Number(l.preorder_qty) || 0,
    })),
  });
}

export type SupplierLineInput = { product_id: string; mode: OrderMode; extra_qty: number };

/** Saves the week's lines; "to order" is always worked out from the mode and number. */
export async function saveSupplierLines(
  admin: Admin,
  weekStart: string,
  lines: SupplierLineInput[],
  preorders: Map<string, number>,
): Promise<void> {
  if (lines.length === 0) return;
  const now = new Date().toISOString();
  const rows = lines.map((l) => {
    const pre = preorders.get(l.product_id) ?? 0;
    return {
      week_start: weekStart,
      product_id: l.product_id,
      preorder_qty: pre,
      order_mode: l.mode,
      extra_qty: l.extra_qty,
      final_qty: finalQtyFor(l.mode, l.extra_qty, pre),
      updated_at: now,
    };
  });
  let { error } = await admin.from("supplier_order_lines").upsert(rows, { onConflict: "week_start,product_id" });
  if (error && /order_mode/.test(error.message)) {
    // Before migration 042: only the "extra" way can be stored.
    ({ error } = await admin.from("supplier_order_lines").upsert(
      rows.map(({ order_mode: _m, ...r }) => r),
      { onConflict: "week_start,product_id" },
    ));
  }
  if (error) throw new Error(`supplier_order_lines: ${error.message}`);
}

/**
 * "ההזמנה נשלחה לספק": saves the lines (the ones given, and every other line
 * as it stands: saved, or the bouquet's default), marks the week as ordered
 * (once), and sets the website's live stock to final − pre-ordered.
 * The stock before is kept so "ביטול השליחה" can restore it.
 */
export async function markSupplierOrderSent(
  admin: Admin,
  lines?: SupplierLineInput[],
  now: Date = new Date(),
  /** The owner who approved; none = approved by itself at the supplier-order time. */
  approvedBy: string | null = null,
): Promise<{ ok: true; state: SupplierState } | { ok: false; reason: "already" }> {
  let state = await loadSupplierState(admin, now);
  if (state.supplierOrderedAt) return { ok: false, reason: "already" };
  if (lines) await saveSupplierLines(admin, state.week.weekStart, lines, state.preorders);
  // Persist every line (also untouched defaults) so the week keeps what was ordered.
  state = await loadSupplierState(admin, now);
  await saveSupplierLines(
    admin,
    state.week.weekStart,
    state.lines.map((l) => ({ product_id: l.product_id, mode: l.mode, extra_qty: l.extra_qty })),
    state.preorders,
  );

  const at = now.toISOString();
  const { data: before } = await admin.from("inventory").select("product_id, live_stock_count, initial_stock_count");
  const claim = await admin
    .from("business_weeks")
    .update({ supplier_ordered_at: at, stock_before_order: before ?? [] })
    .eq("week_start", state.week.weekStart)
    .is("supplier_ordered_at", null)
    .select("week_start");
  // Before migration 041 the copy column doesn't exist: mark without it.
  const { data: claimed, error: claimErr } = claim.error
    ? await admin
        .from("business_weeks")
        .update({ supplier_ordered_at: at })
        .eq("week_start", state.week.weekStart)
        .is("supplier_ordered_at", null)
        .select("week_start")
    : claim;
  if (claimErr) throw new Error(`business_weeks: ${claimErr.message}`);
  if (!claimed || claimed.length === 0) return { ok: false, reason: "already" };

  const stock = state.lines.map((l) => {
    const live = liveStockFor(l.final_qty, l.preorder_qty);
    return { product_id: l.product_id, live_stock_count: live, initial_stock_count: live, updated_at: at };
  });
  if (stock.length > 0) {
    const { error } = await admin.from("inventory").upsert(stock, { onConflict: "product_id" });
    if (error) {
      // Undo the mark so it can be tried again.
      await admin.from("business_weeks").update({ supplier_ordered_at: null }).eq("week_start", state.week.weekStart);
      throw new Error(`inventory: ${error.message}`);
    }
  }
  // Who approved, and the quantities as approved (before later fixes). Ignored before migration 056.
  await admin.from("business_weeks").update({ supplier_approved_by: approvedBy }).eq("week_start", state.week.weekStart);
  for (const l of state.lines) {
    await admin
      .from("supplier_order_lines")
      .update({ approved_qty: l.final_qty })
      .eq("week_start", state.week.weekStart)
      .eq("product_id", l.product_id);
  }
  return { ok: true, state: await loadSupplierState(admin, now) };
}

/**
 * At the supplier-order time the store switches to live sale. If nobody marked
 * the order as sent by then, mark it now with the quantities on the supplier
 * page (saved, or each bouquet's default), so the website has live stock.
 * Cheap when there is nothing to do; never throws.
 */
export async function autoMarkSupplierOrderIfDue(admin: Admin, now: Date = new Date()): Promise<boolean> {
  try {
    const settings = await getServerSettings();
    const week = currentBusinessWeek(settings, now);
    if (now < week.supplierOrderAt) return false;
    const { data, error } = await admin
      .from("business_weeks")
      .select("supplier_ordered_at")
      .eq("week_start", week.weekStart)
      .maybeSingle();
    if (error || (data as { supplier_ordered_at?: string | null } | null)?.supplier_ordered_at) return false;
    const res = await markSupplierOrderSent(admin, undefined, now);
    if (res.ok) console.info(`[supplier] auto-marked the order for week ${week.weekStart}`);
    return res.ok;
  } catch (e) {
    console.error("[supplier] auto-mark failed:", e);
    return false;
  }
}

export function serializeSupplierState(s: SupplierState) {
  return {
    week: {
      weekStart: s.week.weekStart,
      weekEnd: s.week.weekEnd,
      phase: s.week.phase,
      supplierOrderAt: s.week.supplierOrderAt.toISOString(),
    },
    supplierOrderedAt: s.supplierOrderedAt,
    proposedAt: s.proposedAt,
    proposedBy: s.proposedBy,
    approvedBy: s.approvedBy,
    stage: s.stage,
    lines: s.lines,
    message: s.message,
  };
}
