import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { hasRole } from "@/lib/staff/access";
import { getServerSettings } from "@/lib/settings-server";
import { addDays, businessWeekOf, currentBusinessWeek } from "@/lib/staff/week";
import { fridayOfWeek, inOrderWeek } from "@/lib/staff/order-week";
import { weekOrdersRange } from "@/lib/staff/work/ranges";
import { NEED_061, missing061 } from "@/lib/staff/work/m061";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { asOrderMode, finalQtyFor } from "@/lib/staff/owner/supplier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const owner = (w: Parameters<typeof hasRole>[0]) => hasRole(w, "owner");
type Line = {
  product_id: string;
  final_qty: number | null;
  preorder_qty?: number | null;
  extra_qty?: number | null;
  order_mode?: string | null;
  received_qty?: number | null;
  unit_cost?: number | null;
};

/**
 * The supplier order, week by week (demo board "הזמנה מהספק", owners only):
 * no week = the list of past weeks; ?week= = that week's lines (ordered,
 * came, cost), what was paid and the note; the current week also gets last
 * week's ordered / sold per bouquet.
 */
export async function GET(req: Request) {
  const guard = await requireStaff("supplier", owner);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const param = new URL(req.url).searchParams.get("week");
  try {
    const admin = createAdminClient();
    const settings = await getServerSettings();
    const current = currentBusinessWeek(settings).weekStart;

    if (!param) {
      const starts = Array.from({ length: 10 }, (_, i) => addDays(current, -7 * i));
      const [lines, weeks] = await Promise.all([
        admin.from("supplier_order_lines").select("*").in("week_start", starts),
        loadWeeks(admin, starts),
      ]);
      if (lines.error) return serverError(lines.error, "supplier weeks");
      const list = starts
        .map((w) => {
          const mine = ((lines.data ?? []) as (Line & { week_start: string })[]).filter((l) => l.week_start === w);
          const wk = weeks.get(w);
          if (mine.length === 0 && !wk?.supplier_ordered_at) return null;
          const ordered = mine.reduce((a, l) => a + (Number(l.final_qty) || 0), 0);
          const anyReceived = mine.some((l) => l.received_qty !== null && l.received_qty !== undefined);
          const received = mine.reduce((a, l) => a + (Number(l.received_qty ?? l.final_qty) || 0), 0);
          const cost = mine.reduce((a, l) => a + (Number(l.received_qty ?? l.final_qty) || 0) * (Number(l.unit_cost) || 0), 0);
          return {
            weekStart: w,
            friday: fridayOfWeek(w),
            sent: Boolean(wk?.supplier_ordered_at),
            ordered,
            received: anyReceived ? received : null,
            cost: Math.round(cost),
            paid: wk?.supplier_paid ?? null,
          };
        })
        .filter(Boolean);
      return NextResponse.json({ weeks: list, current });
    }

    if (param !== "current" && !ISO.test(param)) return jsonError("שבוע לא תקין", 400);
    const week = businessWeekOf(param === "current" ? current : param, settings);
    const prev = businessWeekOf(addDays(week.weekStart, -7), settings);
    const [linesRes, productsRes, weeks, lastLines, sold] = await Promise.all([
      admin.from("supplier_order_lines").select("*").eq("week_start", week.weekStart),
      admin.from("products").select("id, title, cost_price").order("sort_order").order("title"),
      loadWeeks(admin, [week.weekStart]),
      admin.from("supplier_order_lines").select("*").eq("week_start", prev.weekStart),
      soldIn(admin, prev, settings),
    ]);
    if (linesRes.error) return serverError(linesRes.error, "supplier week");
    const titles = new Map((productsRes.data ?? []).map((p) => [String(p.id), { title: String(p.title), cost: Number(p.cost_price) || 0 }]));
    const wk = weeks.get(week.weekStart);
    const last: Record<string, { ordered: number; sold: number }> = {};
    for (const l of (lastLines.data ?? []) as Line[]) {
      last[l.product_id] = { ordered: Number(l.received_qty ?? l.final_qty) || 0, sold: sold[l.product_id] ?? 0 };
    }
    return NextResponse.json({
      weekStart: week.weekStart,
      friday: fridayOfWeek(week.weekStart),
      isCurrent: week.weekStart === current,
      sent: Boolean(wk?.supplier_ordered_at),
      paid: wk?.supplier_paid ?? null,
      note: wk?.supplier_note ?? "",
      ready061: wk ? wk.ready061 : true,
      last,
      lines: ((linesRes.data ?? []) as Line[])
        .map((l) => ({
          product_id: l.product_id,
          title: titles.get(l.product_id)?.title ?? "זר",
          ordered: Number(l.final_qty) || 0,
          preorder: Number(l.preorder_qty) || 0,
          mode: asOrderMode(l.order_mode),
          qty: Number(l.extra_qty) || 0,
          received: l.received_qty === null || l.received_qty === undefined ? null : Number(l.received_qty),
          unit_cost: l.unit_cost === null || l.unit_cost === undefined ? titles.get(l.product_id)?.cost ?? null : Number(l.unit_cost),
        }))
        // A past week keeps every saved line, so a bouquet set to 0 can be raised again.
        .filter((l) => l.ordered > 0 || (l.received ?? 0) > 0 || param !== "current"),
    });
  } catch (e) {
    return serverError(e, "supplier weeks GET");
  }
}

type WeekRow = { supplier_ordered_at: string | null; supplier_paid: number | null; supplier_note: string | null; ready061: boolean };

async function loadWeeks(admin: ReturnType<typeof createAdminClient>, starts: string[]): Promise<Map<string, WeekRow>> {
  const out = new Map<string, WeekRow>();
  let ready = true;
  let res = await admin.from("business_weeks").select("week_start, supplier_ordered_at, supplier_paid, supplier_note").in("week_start", starts);
  if (res.error && missing061(res.error)) {
    ready = false;
    res = (await admin.from("business_weeks").select("week_start, supplier_ordered_at").in("week_start", starts)) as typeof res;
  }
  for (const r of (res.data ?? []) as { week_start: string; supplier_ordered_at: string | null; supplier_paid?: number | null; supplier_note?: string | null }[]) {
    out.set(r.week_start, {
      supplier_ordered_at: r.supplier_ordered_at,
      supplier_paid: r.supplier_paid === null || r.supplier_paid === undefined ? null : Number(r.supplier_paid),
      supplier_note: r.supplier_note ?? null,
      ready061: ready,
    });
  }
  return out;
}

/** Bouquets sold in a week, per product: website orders and stall sales, not cancelled. */
async function soldIn(admin: ReturnType<typeof createAdminClient>, week: ReturnType<typeof businessWeekOf>, settings: Awaited<ReturnType<typeof getServerSettings>>) {
  const out: Record<string, number> = {};
  try {
    const { data } = await inOrderWeek(admin, admin.from("orders").select("items, status").neq("status", "cancelled").limit(5000), weekOrdersRange(week, settings), week.weekStart);
    for (const o of (data ?? []) as { items: unknown }[]) {
      for (const it of Array.isArray(o.items) ? (o.items as { productId?: string; qty?: number }[]) : []) {
        if (it.productId) out[it.productId] = (out[it.productId] ?? 0) + (Number(it.qty) || 0);
      }
    }
  } catch (e) {
    console.error("supplier weeks sold:", e);
  }
  return out;
}

const Patch = z.object({
  week: z.string().regex(ISO),
  /** Past weeks: what came is only a record (the stock of a closed week doesn't move). */
  lines: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        received_qty: z.number().int().min(0).max(100000).optional(),
        /** Past weeks: the bouquet's rule again; "to order" is worked out from the week's pre-orders. */
        mode: z.enum(["extra", "total"]).optional(),
        extra_qty: z.number().int().min(0).max(100000).optional(),
        unit_cost: z.number().min(0).max(100000).nullable().optional(),
      }),
    )
    .max(200)
    .optional(),
  paid: z.number().min(0).max(10_000_000).nullable().optional(),
  note: z.string().trim().max(500).optional(),
});

export async function PATCH(req: Request) {
  const guard = await requireStaff("supplier", owner);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Patch);
  if (!body.ok) return body.response;
  const v = { ...body.data, lines: body.data.lines ?? [] };
  try {
    const admin = createAdminClient();
    const settings = await getServerSettings();
    const current = currentBusinessWeek(settings).weekStart;
    const week = businessWeekOf(v.week, settings).weekStart;
    if (week > current) return jsonError("השבוע הזה עוד לא התחיל", 400);
    if (week === current && v.lines.some((l) => l.received_qty !== undefined)) {
      // This week's arrivals move the stock: they go through the driver's route.
      return jsonError("את מה שהגיע השבוע רושמים במסך הנהג.", 409);
    }
    if (week === current && v.lines.some((l) => l.mode !== undefined || l.extra_qty !== undefined)) {
      // This week's order moves the website stock: it goes through the supplier route.
      return jsonError("את ההזמנה של השבוע משנים בדף ההזמנה מהספק.", 409);
    }
    // Past weeks: what "to order" is worked out from (the pre-orders saved with the line).
    const ruled = v.lines.filter((l) => l.mode !== undefined && l.extra_qty !== undefined);
    const pre = new Map<string, number>();
    if (ruled.length > 0) {
      const { data, error } = await admin
        .from("supplier_order_lines")
        .select("product_id, preorder_qty")
        .eq("week_start", week)
        .in("product_id", ruled.map((l) => l.product_id));
      if (error) throw error;
      for (const r of data ?? []) pre.set(String(r.product_id), Number(r.preorder_qty) || 0);
    }
    for (const l of v.lines) {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (l.received_qty !== undefined) patch.received_qty = l.received_qty;
      if (l.unit_cost !== undefined) patch.unit_cost = l.unit_cost === null ? null : Math.round(l.unit_cost * 100) / 100;
      if (l.mode !== undefined && l.extra_qty !== undefined) {
        patch.order_mode = l.mode;
        patch.extra_qty = l.extra_qty;
        patch.final_qty = finalQtyFor(l.mode, l.extra_qty, pre.get(l.product_id) ?? 0);
      }
      let { error } = await admin.from("supplier_order_lines").update(patch).eq("week_start", week).eq("product_id", l.product_id);
      if (error && /order_mode/.test(error.message)) {
        // Before migration 042: save without the mode.
        const { order_mode: _m, ...rest } = patch;
        ({ error } = await admin.from("supplier_order_lines").update(rest).eq("week_start", week).eq("product_id", l.product_id));
      }
      if (error) {
        if (/received_qty|unit_cost/.test(error.message)) return jsonError("צריך להריץ את מיגרציה 046 כדי לרשום מה הגיע ובכמה.", 409);
        throw error;
      }
    }
    if (v.paid !== undefined || v.note !== undefined) {
      const patch: Record<string, unknown> = {};
      if (v.paid !== undefined) patch.supplier_paid = v.paid;
      if (v.note !== undefined) patch.supplier_note = v.note || null;
      const { data, error } = await admin.from("business_weeks").update(patch).eq("week_start", week).select("week_start");
      if (error) {
        if (missing061(error)) return jsonError(NEED_061, 409);
        throw error;
      }
      if (!data?.length) return jsonError("השבוע הזה עוד לא נפתח. שמרו קודם את ההזמנה.", 409);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e, "supplier weeks PATCH");
  }
}
