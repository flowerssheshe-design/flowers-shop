import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { resolveWeek } from "@/lib/staff/ops/week-range";
import { addDays } from "@/lib/staff/week";
import { fridayOfWeek, ordersHaveFriday } from "@/lib/staff/order-week";
import { missingRegulars } from "@/lib/staff/owner/week-summary";
import type { OrderRow } from "@/lib/staff/owner/week-math";
import { notConfigured, serverError } from "@/lib/staff/ops/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Weeks looked back on, like the owner's week summary. */
const BACK = 4;

/**
 * "לקוחות קבועים שלא הזמינו השבוע" for the order manager (docs/stock-plan.md
 * §5.6): website customers who ordered in most of the last weeks and have no
 * order for this Friday yet. Same rule as the owner's week summary.
 */
export async function GET() {
  const guard = await requireStaff("orders");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  try {
    const settings = await getServerSettings();
    const admin = createAdminClient();
    const current = resolveWeek(null, settings);
    // This week first, then the weeks before it, newest first.
    const weeks = [current, ...Array.from({ length: BACK }, (_, i) => resolveWeek(addDays(current.weekStart, -7 * (i + 1)), settings))];
    const oldest = weeks[weeks.length - 1];
    const [{ data, error }, hasFriday] = await Promise.all([
      admin.from("orders").select("*").gte("created_at", oldest.from.toISOString()).neq("order_type", "stall"),
      ordersHaveFriday(admin),
    ]);
    if (error) return serverError(error, "orders regulars GET");
    const rows = (data ?? []) as (OrderRow & { for_friday?: string | null })[];
    // An order belongs to the Friday it is for (or, without one, to the week it was made in).
    const bucket = weeks.map((w) => {
      const friday = fridayOfWeek(w.weekStart);
      return rows.filter((o) =>
        hasFriday && o.for_friday
          ? String(o.for_friday).slice(0, 10) === friday
          : o.created_at >= w.from.toISOString() && o.created_at < w.to.toISOString(),
      );
    });
    // total: how many regulars there are at all (none ordered this week = all of them missing).
    return NextResponse.json({
      regulars: missingRegulars(bucket[0], bucket.slice(1)),
      total: missingRegulars([], bucket.slice(1)).length,
    });
  } catch (e) {
    return serverError(e, "orders regulars GET");
  }
}
