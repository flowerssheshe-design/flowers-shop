import { NextResponse } from "next/server";
import { inOrderWeek } from "@/lib/staff/order-week";
import { requireStaff } from "@/lib/staff/guard";
import { preorderTotals } from "@/lib/staff/work/forecast";
import { canDecideDistribution, totalsByStall } from "@/lib/staff/work/distribution";
import { weekOrdersRange } from "@/lib/staff/work/ranges";
import { addDays } from "@/lib/staff/week";
import { jsonError, workContext } from "@/lib/staff/work/server";
import { loadStallSplit } from "@/lib/staff/ops/stall-split-server";
import { hasRole } from "@/lib/staff/access";
import { loadDrops } from "@/lib/staff/work/closing-server";
import { loadDayPlans } from "@/lib/staff/work/day-plan-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Supplier pickup list for the current week (the real supplier order lines,
 * or a forecast from pre-orders when there are none yet), with what each
 * bouquet costs, plus how many go to each stall and who works there.
 */
export async function GET() {
  // The supply runner, and the managers (who write what arrived, from stall management).
  const guard = await requireStaff(["supply", "stalls"]);
  if (!guard.ok) return guard.response;

  try {
    const { admin, settings, week } = await workContext();
    const range = weekOrdersRange(week, settings);
    // The stalls work on Friday only.
    const friday = addDays(week.weekStart, 5);

    const [linesRes, productsRes, invRes, stallsRes, shiftsRes, distRes] = await Promise.all([
      admin
        .from("supplier_order_lines")
        // "*" so received_qty / unit_cost (migration 046) come along when they exist.
        .select("*")
        .eq("week_start", week.weekStart),
      admin
        .from("products")
        .select("id, title, image_url, sort_order, is_active, cost_price")
        .order("sort_order", { ascending: true }),
      admin.from("inventory").select("product_id, live_stock_count"),
      admin
        .from("stalls")
        .select("id, name, location, sort_order, is_open")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      admin
        .from("shifts")
        .select("stall_id, start_time, end_time, employees!shifts_employee_id_fkey(full_name, phone)")
        .eq("work_date", friday)
        .eq("shift_type", "stall")
        .order("start_time", { ascending: true }),
      // After the Thursday-evening lock: what each stall got (pickup orders included).
      admin.from("stall_inventory").select("stall_id, product_id, initial_stock").gt("initial_stock", 0),
    ]);
    const firstError = [linesRes, productsRes, invRes, stallsRes, shiftsRes, distRes].find((r) => r.error);
    if (firstError) {
      console.error("staff/supply GET:", firstError.error);
      return jsonError("לא הצלחנו לטעון את נתוני האיסוף. נסו לרענן.", 500);
    }

    const allProducts = productsRes.data ?? [];
    const titles = new Map(allProducts.map((p) => [String(p.id), String(p.title)]));
    const costs = new Map(allProducts.map((p) => [String(p.id), Number(p.cost_price) || 0]));
    const stockBy = new Map((invRes.data ?? []).map((r) => [String(r.product_id), Number(r.live_stock_count) || 0]));

    let source: "supplier" | "forecast" = "supplier";
    type LineRow = { product_id: string; final_qty: number; picked_up?: boolean; received_qty?: number | null; unit_cost?: number | null; free_qty?: number | null };
    let lines: {
      product_id: string;
      title: string;
      qty: number;
      picked_up: boolean;
      received_qty?: number | null;
      unit_cost?: number | null;
      free_qty?: number;
      cost_price?: number;
    }[] = ((linesRes.data ?? []) as LineRow[])
      .filter((l) => Number(l.final_qty) > 0 || (l.received_qty ?? 0) > 0)
      .map((l) => ({
        product_id: String(l.product_id),
        title: titles.get(String(l.product_id)) ?? "",
        qty: Number(l.final_qty) || 0,
        picked_up: l.picked_up === true,
        received_qty: l.received_qty ?? null,
        unit_cost: l.unit_cost === null || l.unit_cost === undefined ? null : Number(l.unit_cost),
        free_qty: Number(l.free_qty) || 0,
        cost_price: costs.get(String(l.product_id)) ?? 0,
      }))
      .sort((a, b) => a.title.localeCompare(b.title, "he"));

    if ((linesRes.data ?? []).length === 0) {
      source = "forecast";
      const { data: preorders, error } = await inOrderWeek(
        admin,
        admin.from("orders").select("status, items").eq("order_type", "preorder"),
        range,
        week.weekStart,
      );
      if (error) return jsonError("לא הצלחנו לחשב את הצפי מההזמנות", 500);
      lines = preorderTotals(preorders ?? [], titles).map((l) => ({ ...l, picked_up: false }));
    }

    let rowsForStalls: { stall_id: string; product_id: string; qty: number }[] = [];
    // Customer orders waiting at each stall (part of what is dropped there).
    const reserved: Record<string, Record<string, number>> = {};
    try {
      const split = await loadStallSplit(admin);
      for (const [pid, p] of Array.from(split.split.entries())) {
        for (const st of split.stalls) {
          const n = p.pickups[st.id] ?? 0;
          if (n > 0) (reserved[st.id] ??= {})[pid] = n;
        }
      }
      if (split.lockedAt) {
        rowsForStalls = (distRes.data ?? []).map((d) => ({
          stall_id: String(d.stall_id),
          product_id: String(d.product_id),
          qty: Number(d.initial_stock) || 0,
        }));
      } else {
        for (const [pid, p] of Array.from(split.split.entries())) {
          for (const st of split.stalls) {
            const qty = (p.stallFree[st.id] ?? 0) + (p.pickups[st.id] ?? 0);
            if (qty > 0) rowsForStalls.push({ stall_id: st.id, product_id: pid, qty });
          }
        }
      }
    } catch (e) {
      console.error("staff/supply split:", e);
    }

    const scheduled: Record<string, { name: string; phone: string | null; start_time: string; end_time: string }[]> = {};
    for (const s of (shiftsRes.data ?? []) as unknown as {
      stall_id: string | null;
      start_time: string;
      end_time: string;
      employees: { full_name: string; phone: string | null } | null;
    }[]) {
      if (!s.stall_id) continue;
      (scheduled[s.stall_id] ??= []).push({
        name: s.employees?.full_name ?? "",
        phone: s.employees?.phone ?? null,
        start_time: s.start_time.slice(0, 5),
        end_time: s.end_time.slice(0, 5),
      });
    }

    const drops = await loadDrops(admin, friday).catch((e) => {
      console.error("staff/supply drops:", e);
      return {};
    });
    // Driver marks and the sellers' opening and closing times (migration 061; empty before it).
    const [marksRes, closeRes, dayPlans, paidRes] = await Promise.all([
      admin.from("stall_day_marks").select("stall_id, kind, created_at").eq("work_date", friday),
      admin.from("stall_counts").select("stall_id, kind, created_at").eq("work_date", friday),
      loadDayPlans(admin, friday),
      // "*" so it works before migration 061 too.
      admin.from("business_weeks").select("*").eq("week_start", week.weekStart).maybeSingle(),
    ]);
    const marks = {
      ready: !marksRes.error,
      supplierChecked: (marksRes.data ?? []).some((m) => m.kind === "supplier_checked"),
      collected: Object.fromEntries(
        (marksRes.data ?? []).filter((m) => m.kind === "collected" && m.stall_id).map((m) => [String(m.stall_id), String(m.created_at)]),
      ) as Record<string, string>,
    };
    const timesOf = (kind: string) =>
      Object.fromEntries((closeRes.data ?? []).filter((c) => c.kind === kind).map((c) => [String(c.stall_id), String(c.created_at)])) as Record<string, string>;
    const closedAt = timesOf("close");

    // What to pay the supplier for the whole order. One total: the price per bouquet
    // stays with the owner (owner, 2026-12-19).
    const toPay = source === "supplier" ? Math.round(lines.reduce((n, l) => n + l.qty * (l.unit_cost ?? l.cost_price ?? 0), 0) * 100) / 100 : 0;
    const paidRaw = (paidRes.data as { supplier_paid?: number | string | null } | null)?.supplier_paid;

    // Supplier prices are the owner's only (docs/stock-plan.md, section 9).
    const isOwner = hasRole(guard.session.employee, "owner");
    if (!isOwner) lines = lines.map(({ unit_cost: _u, cost_price: _c, ...l }) => l);

    // Who does what this Friday: the driver brings, the folder takes the sellers back.
    // Nobody set to fold = the driver folds too (owner, 2026-12-19). Managers see both.
    const me = guard.session.employee;
    const foldRes = await admin.from("shifts").select("employee_id").eq("work_date", friday).eq("shift_type", "fold");
    const folders = foldRes.error ? [] : ((foldRes.data ?? []) as { employee_id: string | null }[]).map((r) => String(r.employee_id));
    const manager = canDecideDistribution(me);
    const drives = manager || me.work_types.includes("supply_runner");
    const jobs = { drive: drives, fold: manager || (folders.length ? folders.includes(me.id) : drives) };

    return NextResponse.json({
      jobs,
      // Only for whoever goes to the supplier.
      toPay: drives ? toPay : undefined,
      paid: drives ? (paidRaw === null || paidRaw === undefined ? null : Number(paidRaw)) : undefined,
      isOwner,
      drops,
      reserved,
      marks,
      closedAt,
      openedAt: timesOf("open"),
      /** "HH:MM" each stall closes at today. */
      closesAt: Object.fromEntries(Object.entries(dayPlans.plans).map(([id, p]) => [id, p.closes_at])),
      // The split is set in stall management; here everyone sees it. Managers get a link there.
      canManage: canDecideDistribution(guard.session.employee),
      friday,
      week: { start: week.weekStart, end: week.weekEnd, phase: week.phase },
      source,
      lines,
      products: allProducts
        .filter((p) => p.is_active)
        .map((p) => ({
          id: String(p.id),
          title: String(p.title),
          image_url: (p.image_url as string | null) ?? null,
          stock: stockBy.has(String(p.id)) ? stockBy.get(String(p.id))! : null,
        })),
      stalls: (stallsRes.data ?? []).map((s) => ({ id: String(s.id), name: String(s.name), location: s.location ?? null, is_open: s.is_open === true })),
      scheduled,
      // What each stall gets on Friday: the bouquets it sells + the pickup orders waiting there.
      distributedToday: totalsByStall(rowsForStalls),
    });
  } catch (e) {
    console.error("staff/supply GET failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
