import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import { fridayOfWeek } from "@/lib/staff/order-week";
import { jsonError, notConfigured, serverError } from "@/lib/staff/ops/http";
import { loadStallSplit } from "@/lib/staff/ops/stall-split-server";
import { STOCK_REQUEST_STATUSES, missingRequestsTable, type StockRequest } from "@/lib/stock-requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NEED_058 = "צריך להריץ את מיגרציה 058 כדי לראות בקשות מלקוחות.";

/** This week's waitlist / "לבקש בכל זאת" requests (and older ones still open). */
export async function GET() {
  const guard = await requireStaff("orders");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  try {
    const settings = await getServerSettings();
    const friday = fridayOfWeek(currentBusinessWeek(settings).weekStart);
    // The stalls (what is left, who sells) load alongside the list.
    const [{ data, error }, stalls] = await Promise.all([
      createAdminClient()
        .from("stock_requests")
        .select("*")
        .or(`for_friday.gte.${friday},status.eq.open`)
        .order("created_at", { ascending: false })
        .limit(300),
      stallsNow(friday),
    ]);
    if (error) {
      if (missingRequestsTable(error)) return NextResponse.json({ requests: [], missing: NEED_058 });
      return serverError(error, "stock-requests GET");
    }
    return NextResponse.json({ requests: (data ?? []) as StockRequest[], stalls });
  } catch (e) {
    return serverError(e, "stock-requests GET");
  }
}

/**
 * For "לבקש בכל זאת" on Friday: what each stall still has free, and the
 * seller to call there. Never fails the list.
 */
async function stallsNow(friday: string) {
  try {
    const admin = createAdminClient();
    const [split, shifts] = await Promise.all([
      loadStallSplit(admin),
      admin
        .from("shifts")
        .select("stall_id, employees!shifts_employee_id_fkey(full_name, phone)")
        .eq("work_date", friday)
        .eq("shift_type", "stall")
        .order("start_time", { ascending: true }),
    ]);
    const seller = new Map<string, { name: string; phone: string | null }>();
    for (const s of (shifts.data ?? []) as unknown as { stall_id: string | null; employees: { full_name: string; phone: string | null } | null }[]) {
      if (s.stall_id && s.employees && !seller.has(s.stall_id)) seller.set(s.stall_id, { name: s.employees.full_name, phone: s.employees.phone });
    }
    return split.stalls.map((st) => ({
      id: st.id,
      name: st.name,
      seller: seller.get(st.id) ?? null,
      left: Object.fromEntries(Array.from(split.split.entries()).map(([pid, ps]) => [pid, ps.stallFree[st.id] ?? 0])),
    }));
  } catch (e) {
    console.error("stock-requests stalls:", e);
    return [];
  }
}

const PatchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(STOCK_REQUEST_STATUSES as [string, ...string[]]),
});

/** The customer manager marks what was decided. */
export async function PATCH(req: Request) {
  const guard = await requireStaff("orders");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("נתונים לא תקינים", 400);
  try {
    const open = parsed.data.status === "open";
    const { data, error } = await createAdminClient()
      .from("stock_requests")
      .update({
        status: parsed.data.status,
        handled_by: open ? null : guard.session.employee.id,
        handled_at: open ? null : new Date().toISOString(),
      })
      .eq("id", parsed.data.id)
      .select("*")
      .maybeSingle();
    if (error) {
      if (missingRequestsTable(error)) return jsonError(NEED_058, 409);
      return serverError(error, "stock-requests PATCH");
    }
    if (!data) return jsonError("הבקשה לא נמצאה", 404);
    return NextResponse.json({ request: data as StockRequest });
  } catch (e) {
    return serverError(e, "stock-requests PATCH");
  }
}
