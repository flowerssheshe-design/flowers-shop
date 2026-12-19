import "server-only";
// Loads what the owner's "זרים › סטטיסטיקה" needs and builds it with
// bouquet-stats.ts, over the same periods as the "דוכנים" page.

import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { moneyWeekList } from "@/lib/staff/owner/money";
import { weekWindow } from "@/lib/staff/owner/week-math";
import { fridayOfWeek } from "@/lib/staff/order-week";
import { addDays, businessWeekOf, currentBusinessWeek } from "@/lib/staff/week";
import { loadBusinessWeeks, loadOrders, loadProducts, loadStalls, loadSupplierLines } from "@/lib/staff/owner/data";
import { defaultSummaryWeek } from "./week-summary-server";
import { buildBouquetStats, type BouquetStats } from "./bouquet-stats";

type Admin = ReturnType<typeof createAdminClient>;

/** `back`: one Friday, 0 = this week's. Without it, `weeks` Fridays up to the last one that happened. */
export async function loadBouquetStats(admin: Admin, weeks: number, now: Date = new Date(), back: number | null = null): Promise<BouquetStats> {
  const settings = await getServerSettings();
  const latest =
    back === null ? defaultSummaryWeek(settings, now) : businessWeekOf(addDays(currentBusinessWeek(settings, now).weekStart, -7 * back), settings, now);
  const list = moneyWeekList(latest, settings, weeks, now);
  const oldest = list[list.length - 1];
  const starts = list.map((w) => w.weekStart);

  const [orders, products, stalls, supplierLines, businessWeeks] = await Promise.all([
    loadOrders(admin, weekWindow(oldest, settings).from, weekWindow(latest, settings).to),
    loadProducts(admin),
    loadStalls(admin),
    loadSupplierLines(admin, starts),
    loadBusinessWeeks(admin, starts),
  ]);
  // Weeks taken out of the money pages ("מחק מהכסף") are not counted here either.
  const removed = new Set(businessWeeks.filter((b) => b.removed_at).map((b) => b.week_start));
  const statWeeks = list
    .filter((w) => !removed.has(w.weekStart))
    .map((w) => {
      const win = weekWindow(w, settings);
      return { weekStart: w.weekStart, friday: fridayOfWeek(w.weekStart), from: win.from.toISOString(), to: win.to.toISOString() };
    });

  return { ...buildBouquetStats({ weeks: statWeeks, orders, products, stalls, supplierLines }), asked: back === null ? weeks : -1 - back };
}
