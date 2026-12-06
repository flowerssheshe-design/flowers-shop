import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import { fridayOfWeek } from "@/lib/staff/order-week";
import { jsonError, notConfigured, serverError } from "@/lib/staff/ops/http";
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
    const { data, error } = await createAdminClient()
      .from("stock_requests")
      .select("*")
      .or(`for_friday.gte.${friday},status.eq.open`)
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) {
      if (missingRequestsTable(error)) return NextResponse.json({ requests: [], missing: NEED_058 });
      return serverError(error, "stock-requests GET");
    }
    return NextResponse.json({ requests: (data ?? []) as StockRequest[] });
  } catch (e) {
    return serverError(e, "stock-requests GET");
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
