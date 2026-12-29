import { NextResponse } from "next/server";
import { hasRole } from "@/lib/staff/access";
import { requireStaff } from "@/lib/staff/guard";
import { fetchAll } from "@/lib/staff/marketing/data";
import { linkStats, type LinkOrder, type MyLinkResponse } from "@/lib/staff/marketing/link-stats";
import { ownLinkFor } from "@/lib/staff/marketing/worker-link";
import { notConfigured, serverError } from "@/lib/staff/ops/http";
import { buildPayContext, emptyPayContext, sundayOf } from "@/lib/staff/pay-context";
import type { PayEmployee } from "@/lib/staff/payroll";
import { workContext } from "@/lib/staff/work/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

type Admin = Awaited<ReturnType<typeof workContext>>["admin"];
const NOTHING = { rate: 0, week: { orders: 0, earned: 0 }, all: { orders: 0, earned: 0 }, waiting: 0, coming: 0 };

/** Me, with what pay per order needs (order_pay comes with migration 060). */
async function loadMe(admin: Admin, id: string): Promise<PayEmployee & { phone: string | null }> {
  const read = (cols: string) => admin.from("employees").select(cols).eq("id", id).single();
  let { data, error } = await read("id, phone, role, roles, is_active, deleted_at, order_pay");
  if (error && /order_pay/.test(error.message ?? "")) ({ data, error } = await read("id, phone, role, roles, is_active, deleted_at"));
  if (error || !data) throw error ?? new Error("employee not found");
  return { pay_type: null, pay_rate: null, ...(data as unknown as Omit<PayEmployee, "pay_type" | "pay_rate"> & { phone: string | null }) };
}

/** My pay settings over the weeks. Without the tables: my own columns, as on the pay page. */
async function loadHistory(admin: Admin, id: string) {
  const { data, error } = await admin
    .from("employee_pay_history")
    .select("employee_id, effective_week, pay_type, pay_rate, responsibility_pay, order_pay")
    .eq("employee_id", id);
  if (!error) return buildPayContext((data ?? []) as Parameters<typeof buildPayContext>[0], []);
  if (/order_pay|does not exist|schema cache/i.test(error.message ?? "")) return emptyPayContext();
  throw error;
}

/** Orders through my links, in every status; the phone is only for leaving out my own. */
function loadLinkOrders(admin: Admin, linkIds: string[]): Promise<LinkOrder[]> {
  const run = (cols: string) =>
    fetchAll<LinkOrder>((a, b) =>
      admin
        .from("orders")
        .select(cols)
        .in("tracking_link_id", linkIds)
        .neq("order_type", "stall")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(a, b) as unknown as ReturnType<Parameters<typeof fetchAll<LinkOrder>>[0]>,
    );
  const cols = "tracking_link_id, created_at, status, customer_phone";
  // status_before_archive comes with migration 065, for_friday with 058.
  const without = (col: string, next: () => Promise<LinkOrder[]>) => (e: unknown) => {
    if (e instanceof Error && e.message.includes(col)) return next();
    throw e;
  };
  return run(`${cols}, for_friday, status_before_archive`)
    .catch(without("status_before_archive", () => run(`${cols}, for_friday`)))
    .catch(without("for_friday", () => run(cols)));
}

/** "הקישור שלי": my link (made on the first visit) and its numbers. Never who ordered. */
export async function GET() {
  const guard = await requireStaff("me");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const me = guard.session.employee;
  // Owners are not paid per order; their links are on the marketing page.
  if (hasRole(me, "owner")) return NextResponse.json({ isOwner: true, link: null, off: false, ...NOTHING } satisfies MyLinkResponse);
  try {
    const { admin, today } = await workContext();
    // The calendar week: after Friday's closing, until Saturday night, this Friday is still the one to be paid for.
    const mine = await ownLinkFor(admin, me);
    const base = { isOwner: false, link: mine.slug ? { slug: mine.slug } : null, off: mine.off };
    if (mine.ids.length === 0) return NextResponse.json({ ...base, ...NOTHING } satisfies MyLinkResponse);
    const [employee, ctx, orders] = await Promise.all([loadMe(admin, me.id), loadHistory(admin, me.id), loadLinkOrders(admin, mine.ids)]);
    const stats = linkStats({ employee, linkIds: mine.ids, orders, ctx, weekStart: sundayOf(today), today });
    return NextResponse.json({ ...base, ...stats } satisfies MyLinkResponse);
  } catch (e) {
    return serverError(e, "me link GET");
  }
}
