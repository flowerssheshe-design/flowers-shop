import { cleanPhone } from "@/lib/customer-phone";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { consentFields, removePushDevices, updateProfile } from "@/lib/staff/marketing/opt-out";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  full_name: z.string().min(2).max(100).optional(),
  phone: z.string().max(40).optional(),
  address: z.string().max(300).optional().or(z.literal("")),
  notification_opt_in: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  if (!SUPABASE_CONFIGURED) {
    return NextResponse.json(
      { error: "המערכת אינה מוגדרת" },
      { status: 503 },
    );
  }
  const json = await req.json().catch(() => null);
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "נתונים לא תקינים" }, { status: 400 });
  }
  if (parsed.data.phone?.trim()) {
    const phone = cleanPhone(parsed.data.phone);
    if (!phone) return NextResponse.json({ error: "מספר הטלפון לא תקין" }, { status: 400 });
    parsed.data.phone = phone;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { error: "יש להתחבר תחילה" },
      { status: 401 },
    );
  }

  try {
    const admin = createAdminClient();
    const updates: Record<string, unknown> = {};
    if (parsed.data.full_name !== undefined)
      updates.full_name = parsed.data.full_name;
    if (parsed.data.phone !== undefined)
      updates.phone = parsed.data.phone?.trim() || null;
    if (parsed.data.address !== undefined)
      updates.address = parsed.data.address || null;
    if (parsed.data.notification_opt_in !== undefined)
      Object.assign(updates, consentFields(parsed.data.notification_opt_in, "account"));
    const { error } = await updateProfile(admin, user.id, updates);
    if (error) {
      return NextResponse.json(
        { error: "שמירה נכשלה" },
        { status: 500 },
      );
    }
    // "No messages" covers notifications on every device of this account.
    if (parsed.data.notification_opt_in === false) await removePushDevices(admin, [user.id]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "שגיאת שרת" }, { status: 500 });
  }
}