import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { PAYOUT_NOTE_MAX } from "@/lib/staff/payout";
import { jsonError } from "@/lib/staff/work/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  method: z.enum(["bit", "cash", "other"]),
  note: z.string().trim().max(PAYOUT_NOTE_MAX, "כתבו בקצרה").nullable().optional(),
});

/** A worker says how to pay them. Only their own row. */
export async function PUT(req: Request) {
  const guard = await requireStaff("me");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "הנתונים שנשלחו לא תקינים", 400);
  const { method, note } = parsed.data;
  const { error } = await createAdminClient()
    .from("employees")
    .update({ payout_method: method, payout_note: method === "other" ? note || null : null })
    .eq("id", guard.session.employee.id);
  if (error) {
    console.error("me/payout:", error.message);
    return jsonError(/payout_/.test(error.message ?? "") ? "צריך להריץ את מיגרציה 066 כדי לשמור." : "לא הצלחנו לשמור. נסו שוב.", 500);
  }
  return NextResponse.json({ ok: true });
}
