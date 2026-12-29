import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { followersToUpdate, parsePayDefaults, payDefaultsWrites, payValuesOf } from "@/lib/staff/pay-defaults";
import { NEED_062, hasFoldColumns, loadPayDefaults, loadPayrollEmployees, readPayDefaults, writePay } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const guard = await requireStaff("payroll");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  try {
    return NextResponse.json({ defaults: await readPayDefaults(createAdminClient()) });
  } catch (e) {
    return serverError(e, "payroll defaults");
  }
}

const money = z.number().min(0).max(100000).nullable();
const rated = z.object({ pay_type: z.enum(["hourly", "per_shift"]), pay_rate: z.number().min(0).max(100000) });
const Body = z.object({
  driver: rated.nullable(),
  folder: rated.nullable().optional(),
  ops_manager: money,
  customer_manager: money,
  marketing: money,
  order_pay: money,
  // Sellers and the courier. Older screens don't send them: a missing field keeps its saved value.
  seller: rated.nullable().optional(),
  courier: money.optional(),
  seller_own: z.record(z.string().uuid(), rated).optional(),
  courier_own: z.record(z.string().uuid(), z.number().min(0).max(100000)).optional(),
});

/**
 * Pay by job type. Every employee who followed the old pay of their job moves
 * to the new one (from this week on), then it is saved. Own pay stays.
 * Only the row that changed is written (see WEEK_PAY_KEY).
 */
export async function PUT(req: Request) {
  const guard = await requireStaff("payroll");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  try {
    const admin = createAdminClient();
    const { defaults: before, hasWeekRow } = await loadPayDefaults(admin);
    const after = parsePayDefaults({ ...before, ...body.data });
    // Check before saving anything, so a folding rate is never kept that the workers can't get.
    if (after.folder && after.folder.pay_rate !== before.folder?.pay_rate && !(await hasFoldColumns(admin))) return jsonError(NEED_062, 409);
    const employees = (await loadPayrollEmployees(admin)).filter((e) => !e.deleted_at && e.is_active !== false);
    const moves = followersToUpdate(
      employees.map((e) => ({ ...e, pay: payValuesOf(e) })),
      before,
      after,
    );
    for (const m of moves) {
      const target = employees.find((e) => e.id === m.id)!;
      const res = await writePay(admin, target, m.pay, guard.session.employee.id, (m.pay.order_pay ?? 0) > 0);
      if (!res.ok) return res.status === 500 ? serverError(res.error, "payroll defaults apply") : jsonError(res.error, res.status);
    }
    // Last, so a try that stopped in the middle still finds, on the next try, who has the old pay.
    for (const row of payDefaultsWrites(before, after, hasWeekRow)) {
      const { error } = await admin
        .from("system_settings")
        .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) return serverError(error, "payroll defaults save");
    }
    return NextResponse.json({ ok: true, defaults: after, updated: moves.length });
  } catch (e) {
    return serverError(e, "payroll defaults");
  }
}
