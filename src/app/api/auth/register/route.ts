import { NextResponse } from "next/server";
import { z } from "zod";
import { applyCookies, createClientForRoute } from "@/lib/supabase/server";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { REF_COOKIE } from "@/lib/staff/marketing/tracking";
import { readCookie, resolveActiveLinkId } from "@/lib/staff/marketing/ref-server";
import { claimOrder } from "@/lib/order-claim";
import { consentFields, updateProfile } from "@/lib/staff/marketing/opt-out";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const Body = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(200),
  full_name: z.string().min(2).max(100),
  /** Marketing messages: only when the customer ticked the box (סעיף 30א לחוק התקשורת). */
  notification_opt_in: z.boolean().optional().default(false),
  /** Signed up from an order's own page: the order joins the account. */
  order_token: z.string().max(100).optional(),
});

export async function POST(req: Request) {
  if (!SUPABASE_CONFIGURED) {
    return NextResponse.json(
      { error: "שרת האימות אינו מוגדר" },
      { status: 503 },
    );
  }

  const json = await req.json().catch(() => null);
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "נתונים לא תקינים" }, { status: 400 });
  }

  const { supabase, cookiesToSet } = await createClientForRoute();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.full_name,
        notification_opt_in: parsed.data.notification_opt_in,
        // Tells a real tick from the older, already ticked box (migration 063).
        ...(parsed.data.notification_opt_in ? { marketing_consent: "signup_v2" } : {}),
      },
      // Skip email confirmation in dev. Remove this for production and
      // configure Supabase project's "Confirm email" setting instead.
      emailRedirectTo: undefined,
    },
  });

  if (error || !data.user) {
    return applyCookies(
      NextResponse.json(
        {
          error:
            error?.message ??
            "ההרשמה נכשלה — אם האימייל טעון אישור, בדקו את תיבת הדואר.",
        },
        { status: 400 },
      ),
      cookiesToSet,
    );
  }

  // The consent and its time, also when the sign-up trigger still has the old default.
  try {
    const { error: consentError } = await updateProfile(
      createAdminClient(),
      data.user.id,
      consentFields(parsed.data.notification_opt_in, "signup"),
    );
    if (consentError) console.error("signup consent error:", consentError.message);
  } catch (e) {
    console.error("signup consent error:", e);
  }

  // Marketing attribution: which tracking link (/go/<slug>) brought this customer.
  try {
    const admin = createAdminClient();
    const linkId = await resolveActiveLinkId(admin, readCookie(req, REF_COOKIE));
    if (linkId) {
      const { error: refError } = await admin
        .from("profiles")
        .update({ signup_link_id: linkId })
        .eq("id", data.user.id);
      if (refError) console.error("signup_link_id update error:", refError.message);
    }
  } catch (e) {
    console.error("signup attribution error:", e);
  }

  // signUp returns a user even when the session is null (email confirmation
  // required). Surface that to the client.
  if (!data.session) {
    return applyCookies(
      NextResponse.json(
        {
          error:
            "נדרש אישור אימייל. בדקו את תיבת הדואר או כבו 'Confirm email' ב-Supabase Auth settings.",
        },
        { status: 400 },
      ),
      cookiesToSet,
    );
  }

  if (parsed.data.order_token) await claimOrder(createAdminClient(), data.user.id, parsed.data.order_token);

  const res = NextResponse.json({
    ok: true,
    user: {
      id: data.user.id,
      email: data.user.email ?? null,
    },
  });
  return applyCookies(res, cookiesToSet);
}