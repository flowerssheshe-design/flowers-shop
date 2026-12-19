import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { PAY_DEFAULTS_KEY, followersToUpdate, parsePayDefaults, payValuesOf } from "@/lib/staff/pay-defaults";
import { NEED_062, hasFoldColumns, loadPayrollEmployees, readPayDefaults, writePay } from "../shared";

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
const Body = z.object({
  driver: z.object({ pay_type: z.enum(["hourly", "per_shift"]), pay_rate: z.number().min(0).max(100000) }).nullable(),
  folder: z.object({ pay_type: z.enum(["hourly", "per_shift"]), pay_rate: z.number().min(0).max(100000) }).nullable().optional(),
  ops_manager: money,
  customer_manager: money,
  marketing: money,
  order_pay: money,
});

/**
 * Pay by job type. Saved, then every employee who followed the old pay of
 * their job moves to the new one (from this week on). Own pay stays.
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
    const before = await readPayDefaults(admin);
    const after = parsePayDefaults(body.data);
    // Check before saving anything, so a folding rate is never kept that the workers can't get.
    if (after.folder && after.folder.pay_rate !== before.folder?.pay_rate && !(await hasFoldColumns(admin))) return jsonError(NEED_062, 409);
    const { error } = await admin
      .from("system_settings")
      .upsert({ key: PAY_DEFAULTS_KEY, value: after, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) return serverError(error, "payroll defaults save");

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
    return NextResponse.json({ ok: true, defaults: after, updated: moves.length });
  } catch (e) {
    return serverError(e, "payroll defaults");
  }
}
