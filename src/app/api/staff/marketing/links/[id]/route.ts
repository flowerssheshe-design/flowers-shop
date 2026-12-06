import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { isUuid } from "@/lib/staff/marketing/tracking";
import { hasRole } from "@/lib/staff/access";
import { isValidSlug } from "@/lib/staff/marketing/slug";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z
  .object({
    name: z.string().trim().min(2, "שם קצר מדי").max(80, "שם ארוך מדי").optional(),
    source: z.string().trim().max(60).optional().nullable(),
    is_active: z.boolean().optional(),
    /** Whose link it is (owner only; null = nobody's). */
    employee_id: z.string().uuid().nullable().optional(),
    /** The code after /go/ (owner only: links shared with the old code stop counting). */
    slug: z.string().trim().toLowerCase().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, "אין מה לשמור");

/** Rename / change source / activate or deactivate. Only the owner changes the slug or whose link it is. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const guard = await requireStaff("marketing_links");
  if (!guard.ok) return guard.response;
  if (!isUuid(params.id)) return NextResponse.json({ error: "קישור לא נמצא" }, { status: 404 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "נתונים לא תקינים" }, { status: 400 });
  }
  if (parsed.data.employee_id !== undefined && !hasRole(guard.session.employee, "owner")) {
    return NextResponse.json({ error: "רק הבעלים קובע של איזה עובד הקישור." }, { status: 403 });
  }
  if (parsed.data.slug !== undefined) {
    if (!hasRole(guard.session.employee, "owner")) {
      return NextResponse.json({ error: "רק הבעלים משנה את הקוד בקישור." }, { status: 403 });
    }
    if (!isValidSlug(parsed.data.slug)) {
      return NextResponse.json(
        { error: "הקוד בקישור יכול להכיל רק אותיות באנגלית קטנות, ספרות ומקפים (2–49 תווים)." },
        { status: 400 },
      );
    }
  }
  const patch: Record<string, unknown> = { ...parsed.data };
  if ("source" in patch) patch.source = parsed.data.source || null;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("tracking_links")
    .update(patch)
    .eq("id", params.id)
    .select("*")
    .maybeSingle();
  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "כבר יש קישור עם הקוד הזה. בחרו קוד אחר." }, { status: 409 });
    }
    if (/employee_id/.test(error.message ?? "")) {
      return NextResponse.json({ error: "צריך להריץ את מיגרציה 060 כדי לשייך קישור לעובד." }, { status: 409 });
    }
    console.error("tracking link update error:", error);
    return NextResponse.json({ error: "השמירה נכשלה. נסו שוב." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "קישור לא נמצא" }, { status: 404 });
  return NextResponse.json({ link: data });
}
