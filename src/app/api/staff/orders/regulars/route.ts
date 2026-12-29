import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { resolveWeek } from "@/lib/staff/ops/week-range";
import { addDays } from "@/lib/staff/week";
import { fridayOfWeek, ordersHaveFriday } from "@/lib/staff/order-week";
import { missingRegulars } from "@/lib/staff/owner/week-summary";
import type { OrderRow } from "@/lib/staff/owner/week-math";
import { SHOP_NAME, formatPhone } from "@/lib/shop";
import { loadCustomerStats } from "@/lib/staff/marketing/data";
import { optedOutPhones } from "@/lib/staff/marketing/opt-out";
import { toIntlPhone } from "@/lib/staff/marketing/segments";
import { notConfigured, serverError } from "@/lib/staff/ops/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Weeks looked back on, like the owner's week summary. */
const BACK = 4;

/**
 * "לקוחות קבועים שלא הזמינו השבוע" for the order manager (docs/stock-plan.md
 * §5.6): website customers who ordered in most of the last weeks and have no
 * order for this Friday yet. Same rule as the owner's week summary, without
 * customers who asked for no messages. `can_message`: may get the WhatsApp
 * reminder (an advertisement, so it needs consent); the others can be called.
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
    const [missing, all] = [missingRegulars(bucket[0], bucket.slice(1)), missingRegulars([], bucket.slice(1))];
    const [refused, customers] = await Promise.all([
      optedOutPhones(admin, all.map((c) => c.phone)),
      all.length > 0 ? loadCustomerStats(admin) : [],
    ]);
    const agreed = new Set(customers.filter((c) => c.optedIn).map((c) => c.phone));
    const allowed = (c: { phone: string }) => !refused.has(toIntlPhone(c.phone) ?? "");
    return NextResponse.json({
      regulars: missing.filter(allowed).map((c) => ({ ...c, can_message: agreed.has(toIntlPhone(c.phone)) })),
      total: all.filter(allowed).length,
      sender: [SHOP_NAME, settings.pickup_address, formatPhone(settings.business_phone)].filter(Boolean).join(", "),
    });
  } catch (e) {
    return serverError(e, "orders regulars GET");
  }
}
