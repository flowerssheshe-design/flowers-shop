import { NextResponse } from "next/server";
import { notAfterWeek } from "@/lib/staff/order-week";
import { addDays } from "@/lib/staff/week";
import { requireStaff } from "@/lib/staff/guard";
import { weekOrdersRange } from "@/lib/staff/work/ranges";
import { deliveriesAccess } from "@/lib/staff/work/deliveries-server";
import { jsonError, workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// "*" so pickup_stall_id (the stall the bouquets come from, migration 043) comes along when it exists.
const FIELDS = "*";

/**
 * The week's delivery orders for the courier of the week (and owner / ops):
 * approved ones still to deliver (including leftovers from earlier weeks),
 * and the ones delivered this week.
 */
export async function GET() {
  const guard = await requireStaff("deliveries");
  if (!guard.ok) return guard.response;
  const me = guard.session.employee;

  try {
    const { admin, settings, week } = await workContext();
    const access = await deliveriesAccess(admin, me, week.weekStart);
    const base = {
      week: { start: week.weekStart, end: week.weekEnd },
      courier: { id: access.courierId, name: access.courierName },
    };
    if (!access.allowed) return NextResponse.json({ ...base, allowed: false });

    const range = weekOrdersRange(week, settings);
    const [pendingRes, doneRes] = await Promise.all([
      notAfterWeek(
        admin,
        admin
          .from("orders")
          .select(FIELDS)
          .eq("status", "approved")
          .eq("delivery_type", "delivery")
          .lt("created_at", range.to)
          .order("created_at", { ascending: true }),
        week.weekStart,
      ),
      admin
        .from("orders")
        .select(FIELDS)
        .eq("status", "completed")
        .eq("delivery_type", "delivery")
        .gte("delivered_at", range.from)
        .lt("delivered_at", range.to)
        .order("delivered_at", { ascending: false }),
    ]);
    if (pendingRes.error || doneRes.error) {
      console.error("staff/deliveries GET:", pendingRes.error ?? doneRes.error);
      return jsonError("לא הצלחנו לטעון את המשלוחים. נסו לרענן.", 500);
    }

    // Where the courier picks up each delivery's bouquets (the delivery-point stall), and its seller's phone.
    const friday = addDays(week.weekStart, 5);
    const [{ data: stallRows }, { data: shiftRows }] = await Promise.all([
      admin.from("stalls").select("id, name, location"),
      admin
        .from("shifts")
        .select("stall_id, start_time, employees!shifts_employee_id_fkey(full_name, phone)")
        .eq("work_date", friday)
        .eq("shift_type", "stall")
        .order("start_time", { ascending: true }),
    ]);
    const sellerBy = new Map<string, { name: string; phone: string | null }>();
    for (const r of (shiftRows ?? []) as unknown as { stall_id: string | null; employees: { full_name: string; phone: string | null } | null }[]) {
      if (r.stall_id && r.employees && !sellerBy.has(String(r.stall_id))) {
        sellerBy.set(String(r.stall_id), { name: r.employees.full_name, phone: r.employees.phone });
      }
    }
    const stallsById = new Map(
      (stallRows ?? []).map((s) => [
        String(s.id),
        { id: String(s.id), name: String(s.name), location: (s.location as string | null) ?? null, seller: sellerBy.get(String(s.id)) ?? null },
      ]),
    );
    const withSource = <T extends Record<string, unknown>>(o: T) => ({
      ...o,
      take_from: o.pickup_stall_id ? stallsById.get(String(o.pickup_stall_id)) ?? null : null,
      with_courier: Boolean(o.courier_took_at),
    });

    const pending = (pendingRes.data ?? []).map((o) => ({
      ...withSource(o as Record<string, unknown>),
      from_earlier_week: String(o.created_at) < range.from,
    }));
    return NextResponse.json({
      ...base,
      allowed: true,
      // Before migration 061 there is no "with the courier": every delivery counts as in hand.
      handoffReady: (pendingRes.data ?? []).every((o) => "courier_took_at" in (o as Record<string, unknown>)),
      pending,
      delivered: (doneRes.data ?? []).map((o) => withSource(o as Record<string, unknown>)),
    });
  } catch (e) {
    console.error("staff/deliveries GET failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
