import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { addDays, currentBusinessWeek } from "@/lib/staff/week";
import {
  ensureBusinessWeek,
  loadBudgets,
  carryBudgetForward,
  loadEmployees,
  loadExpenses,
  loadOrders,
  loadPayContext,
  loadProducts,
  loadShifts,
  loadSupplierLines,
} from "./data";
import { WeekActionError, closeWeekByHand, ensureWeekClosed, type OpenWeekRow, type WeekCloseResult, type WeekCloseStore } from "./week-close";

type Admin = ReturnType<typeof createAdminClient>;

/** A column a newer migration adds is not there yet. */
export function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42703" || err.code === "PGRST204" || /column .* does not exist|Could not find the '.*' column/i.test(err.message ?? "");
}

/** Inserts an archive row, dropping columns the live table doesn't have (same fallback as the old weekly reset). */
async function insertArchiveRow(admin: Admin, payload: Record<string, unknown>): Promise<string> {
  const attempt: Record<string, unknown> = { ...payload };
  const required = new Set(["week_start", "week_end"]);
  for (let i = 0; i < 40; i++) {
    const { data, error } = await admin.from("weekly_archives").insert(attempt).select("id").single();
    if (!error && data) return String((data as { id: string }).id);
    const msg = `${error?.message ?? ""} ${error?.details ?? ""}`;
    const missing = /column\s+["']?([a-z_0-9]+)["']?\s+(?:of\s+relation|does not exist)/i.exec(msg)?.[1]
      ?? /Could not find the '([a-z_0-9]+)' column/i.exec(msg)?.[1];
    if (missing && missing in attempt && !required.has(missing)) {
      delete attempt[missing];
      continue;
    }
    throw new Error(`weekly_archives: ${error?.message ?? "insert failed"}`);
  }
  throw new Error("weekly_archives: insert failed");
}

export function supabaseWeekCloseStore(admin: Admin): WeekCloseStore {
  return {
    ensureWeekRow: (weekStart, supplierOrderAt) => ensureBusinessWeek(admin, weekStart, supplierOrderAt),

    async openWeeksBefore(before) {
      const run = (withReopen: boolean) => {
        let q = admin
          .from("business_weeks")
          .select("week_start, archive_id, close_started_at, closed_at")
          .is("closed_at", null)
          .lt("week_start", before);
        // A week reopened for editing is closed again only by hand (migration 052).
        if (withReopen) q = q.is("reopened_at", null);
        return q.order("week_start", { ascending: true });
      };
      let { data, error } = await run(true);
      if (error && isMissingColumnError(error)) ({ data, error } = await run(false));
      if (error) throw new Error(`business_weeks: ${error.message}`);
      return (data ?? []) as OpenWeekRow[];
    },

    async weekRow(weekStart) {
      const { data, error } = await admin
        .from("business_weeks")
        .select("week_start, archive_id, close_started_at, closed_at")
        .eq("week_start", weekStart)
        .maybeSingle();
      if (error) throw new Error(`business_weeks: ${error.message}`);
      return (data as OpenWeekRow | null) ?? null;
    },

    async claim(weekStart, now, staleBefore) {
      const { data, error } = await admin
        .from("business_weeks")
        .update({ close_started_at: now.toISOString() })
        .eq("week_start", weekStart)
        .is("closed_at", null)
        .or(`close_started_at.is.null,close_started_at.lt.${staleBefore.toISOString()}`)
        .select("week_start");
      if (error) throw new Error(`business_weeks: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async release(weekStart) {
      await admin.from("business_weeks").update({ close_started_at: null }).eq("week_start", weekStart).is("closed_at", null);
    },

    async finish(weekStart, archiveId, now) {
      const base = { closed_at: now.toISOString(), archive_id: archiveId, close_started_at: null };
      let { error } = await admin.from("business_weeks").update({ ...base, reopened_at: null }).eq("week_start", weekStart);
      if (error && isMissingColumnError(error)) ({ error } = await admin.from("business_weeks").update(base).eq("week_start", weekStart));
      if (error) throw new Error(`business_weeks: ${error.message}`);
    },

    async loadWeekData(weekStart, window) {
      // A week nobody changed the budget of closes with the previous week's budget.
      await carryBudgetForward(admin, weekStart);
      const [orders, products, expenses, employees, shifts, lines, bw, budgets, payContext] = await Promise.all([
        loadOrders(admin, window.from, window.to),
        loadProducts(admin),
        loadExpenses(admin),
        loadEmployees(admin),
        loadShifts(admin, weekStart, addDays(weekStart, 6)),
        loadSupplierLines(admin, [weekStart]),
        admin.from("business_weeks").select("supplier_ordered_at").eq("week_start", weekStart).maybeSingle(),
        loadBudgets(admin, [weekStart]),
        // The Friday is over for this week, also when it closes on Friday itself.
        loadPayContext(admin, { strict: true, asOf: addDays(weekStart, 6) }),
      ]);
      return {
        orders,
        products,
        expenses,
        employees,
        shifts,
        supplierLines: lines,
        supplierOrdered: Boolean((bw.data as { supplier_ordered_at?: string | null } | null)?.supplier_ordered_at),
        budget: budgets.get(weekStart),
        payContext,
      };
    },

    async findArchive(weekStartIso) {
      const { data } = await admin.from("weekly_archives").select("id").eq("week_start", weekStartIso).maybeSingle();
      return data ? String((data as { id: string }).id) : null;
    },

    insertArchive: (payload) => insertArchiveRow(admin, payload),

    async upsertPayroll(rows) {
      const save = (list: object[]) => admin.from("payroll_weeks").upsert(list, { onConflict: "week_start,employee_id" });
      let { error } = await save(rows);
      // Before migration 066 only the total is kept.
      if (error && isMissingColumnError(error)) {
        ({ error } = await save(rows.map(({ responsibility_amount: _r, orders_count: _c, orders_amount: _a, ...row }) => row)));
      }
      if (error) throw new Error(`payroll_weeks: ${error.message}`);
    },

    async archiveOrders(ids) {
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        // What each order was is kept (migration 065): a worker's link order still counts for them.
        for (const was of ["completed", "approved", "pending_payment"]) {
          const kept = await admin.from("orders").update({ status: "archived", status_before_archive: was }).in("id", part).eq("status", was);
          if (kept.error && isMissingColumnError(kept.error)) break;
          if (kept.error) throw new Error(`orders: ${kept.error.message}`);
        }
        const { error } = await admin
          .from("orders")
          .update({ status: "archived" })
          .in("id", part)
          .neq("status", "cancelled");
        if (error) throw new Error(`orders: ${error.message}`);
      }
    },

    async isSupplierOrdered(weekStart) {
      const { data } = await admin.from("business_weeks").select("supplier_ordered_at").eq("week_start", weekStart).maybeSingle();
      return Boolean((data as { supplier_ordered_at?: string | null } | null)?.supplier_ordered_at);
    },

    async resetLiveStock() {
      const { error } = await admin
        .from("inventory")
        .update({ live_stock_count: 0, initial_stock_count: 0, updated_at: new Date().toISOString() })
        .not("product_id", "is", null);
      if (error) throw new Error(`inventory: ${error.message}`);
    },
  };
}

/** Closes past weeks using the live DB. Used by the dashboard API and the cron route. */
export async function runWeekClose(now: Date = new Date()): Promise<WeekCloseResult> {
  const admin = createAdminClient();
  const settings = await getServerSettings();
  return ensureWeekClosed(supabaseWeekCloseStore(admin), settings, now);
}

/**
 * Closes past weeks before a page reads them, so a finished week's pay is
 * saved and shows (pay and money pages). Never fails the page. Once all past
 * weeks are closed there is nothing to do until the next week, so for a few
 * minutes it isn't asked again: these pages open faster.
 */
let allClosed: { week: string; until: number } | null = null;
export async function closePastWeeksQuietly(now: Date = new Date(), where = "staff"): Promise<void> {
  try {
    const week = currentBusinessWeek(await getServerSettings(), now).weekStart;
    if (allClosed?.week === week && now.getTime() < allClosed.until) return;
    const r = await runWeekClose(now);
    if (!r.errors.length && !r.skipped.length) allClosed = { week, until: now.getTime() + 5 * 60_000 };
    if (r.errors.length) console.error(`[${where}] week close errors:`, r.errors);
  } catch (e) {
    console.error(`[${where}] week close failed:`, e);
  }
}

/** "סגור שוב": closes a week that was reopened for editing. */
export async function runCloseWeekByHand(weekStart: string, now: Date = new Date()): Promise<void> {
  const admin = createAdminClient();
  const settings = await getServerSettings();
  await closeWeekByHand(supabaseWeekCloseStore(admin), weekStart, settings, now);
}

/**
 * "פתח לעריכה": a closed week becomes open again. Its pay snapshots and its
 * archive row are dropped (while open, pay is computed live from the
 * schedule, like any open week), and closing it again writes fresh ones.
 * The automatic close leaves it open until it is closed by hand.
 */
export async function reopenWeek(weekStart: string, now: Date = new Date()): Promise<void> {
  const admin = createAdminClient();
  const settings = await getServerSettings();
  if (weekStart >= currentBusinessWeek(settings, now).weekStart) throw new WeekActionError("השבוע הנוכחי עוד פתוח.");
  const { data: row, error } = await admin
    .from("business_weeks")
    .select("week_start, archive_id, closed_at")
    .eq("week_start", weekStart)
    .maybeSingle();
  if (error) throw new Error(`business_weeks: ${error.message}`);
  if (!row) throw new WeekActionError("השבוע לא נמצא.");
  const r = row as { archive_id: string | null; closed_at: string | null };
  if (!r.closed_at) return;

  const upd = await admin
    .from("business_weeks")
    .update({ closed_at: null, close_started_at: null, archive_id: null, reopened_at: now.toISOString() })
    .eq("week_start", weekStart);
  if (upd.error) {
    if (isMissingColumnError(upd.error)) throw new WeekActionError("צריך להריץ את מיגרציה 052 כדי לפתוח שבוע לעריכה.");
    throw new Error(`business_weeks: ${upd.error.message}`);
  }
  const pw = await admin.from("payroll_weeks").delete().eq("week_start", weekStart);
  if (pw.error) throw new Error(`payroll_weeks: ${pw.error.message}`);
  if (r.archive_id) await admin.from("weekly_archives").delete().eq("id", r.archive_id);
}

/** "מחק מהכסף" / "החזר": the week is left out of (or back in) the money pages. Nothing else is deleted. */
export async function setWeekRemoved(weekStart: string, removed: boolean, now: Date = new Date()): Promise<void> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("business_weeks")
    .update({ removed_at: removed ? now.toISOString() : null })
    .eq("week_start", weekStart)
    .select("week_start");
  if (error) {
    if (isMissingColumnError(error)) throw new WeekActionError("צריך להריץ את מיגרציה 052 כדי למחוק שבוע מהכסף.");
    throw new Error(`business_weeks: ${error.message}`);
  }
  if (!data || data.length === 0) throw new WeekActionError("השבוע לא נמצא.");
}
