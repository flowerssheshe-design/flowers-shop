import { NextResponse } from "next/server";
import { z } from "zod";
import { readPayDefaults, writePay } from "@/app/api/staff/payroll/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageTeam } from "@/lib/staff/access";
import { requireStaff } from "@/lib/staff/guard";
import { approveApplication, declineApplication, type ApplicationRow, type DecideIo, type KnownEmployee } from "@/lib/staff/join/applications";
import { NEED_064, missing064 } from "@/lib/staff/join/m064";
import { UUID_RE, jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import { defaultPayFor } from "@/lib/staff/pay-defaults";
import { forgetStaffSessions } from "@/lib/staff/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  action: z.enum(["approve", "decline"]),
  /** The jobs the owner chose; left out = the jobs asked for. */
  work_types: z.array(z.string().max(40)).max(10).optional(),
});

const NEED_062 = "צריך להריץ את מיגרציה 062 כדי לתת את העבודה \"פירוק דוכנים\".";

type Admin = ReturnType<typeof createAdminClient>;

function decideIo(admin: Admin, by: string): DecideIo {
  const decided = () => ({ pin_hash: null, decided_by: by, decided_at: new Date().toISOString() });
  return {
    application: async (id) => {
      const { data, error } = await admin
        .from("worker_applications")
        .select("id, full_name, phone, work_types, status, pin_hash")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data as ApplicationRow | null;
    },
    employeeById: async (id) => {
      const { data, error } = await admin.from("employees").select("id, deleted_at").eq("id", id).maybeSingle();
      if (error) throw error;
      return data ? { deleted: Boolean((data as { deleted_at?: string | null }).deleted_at) } : null;
    },
    employeeByPhone: async (phone) => {
      const { data, error } = await admin
        .from("employees")
        .select("id, full_name, is_active, role, roles, work_types")
        .eq("phone", phone)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      return data as KnownEmployee | null;
    },
    createWorker: async (row) => {
      const { error } = await admin.from("employees").insert({ ...row, role: "worker", roles: [], is_active: true });
      if (error?.code === "23505") return false;
      if (error) throw error;
      return true;
    },
    setJobs: async (employeeId, work_types) => {
      const { error } = await admin.from("employees").update({ work_types, is_active: true }).eq("id", employeeId);
      if (error) throw error;
    },
    // Like adding an employee on the team page: the pay the owner set for the job, when there is one.
    givePay: async (employeeId, work_types) => {
      try {
        const person = { role: "worker", roles: [], work_types };
        const pay = defaultPayFor(person, await readPayDefaults(admin));
        if ([pay.pay_rate, pay.responsibility_pay, pay.order_pay, pay.fold_pay_rate ?? null].every((x) => x === null)) return;
        const res = await writePay(admin, { ...person, id: employeeId, full_name: "", pay_type: null, pay_rate: null }, pay, by, false);
        if (!res.ok) console.error("approve sign-up, pay:", res.error);
      } catch (e) {
        console.error("approve sign-up, pay:", e);
      }
    },
    approved: async (id, employee_id) => {
      const { error } = await admin
        .from("worker_applications")
        .update({ status: "approved", employee_id, ...decided() })
        .eq("id", id)
        .neq("status", "approved");
      if (error) throw error;
    },
    declined: async (id) => {
      const { data, error } = await admin
        .from("worker_applications")
        .update({ status: "declined", ...decided() })
        .eq("id", id)
        .eq("status", "new")
        .select("id");
      if (error) throw error;
      return (data ?? []).length > 0;
    },
  };
}

/** Approve or decline a sign-up. Owners only. The rules: lib/staff/join/applications.ts. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff("team", canManageTeam);
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const id = (await ctx.params).id;
  if (!UUID_RE.test(id)) return jsonError("ההרשמה הזאת לא נמצאה. רעננו את הדף.", 404);
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  try {
    const io = decideIo(createAdminClient(), guard.session.employee.id);
    const res =
      body.data.action === "approve" ? await approveApplication(io, id, body.data.work_types) : await declineApplication(io, id);
    // The team changed: staff sessions read them fresh (see session.ts).
    forgetStaffSessions();
    if (!res.ok) return jsonError(res.error, res.status);
    return NextResponse.json({ ok: true, result: "result" in res ? res.result : "declined" });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (missing064(err)) return jsonError(NEED_064, 409);
    if (/employees_work_types_check/.test(err?.message ?? "")) return jsonError(NEED_062, 409);
    return serverError(e, "applications POST");
  }
}
