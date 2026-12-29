import { cleanPhone } from "@/lib/customer-phone";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek } from "@/lib/staff/week";
import { fridayOfWeek } from "@/lib/staff/order-week";
import { clientIp, rateLimit } from "@/lib/staff/marketing/rate-limit";
import { missingRequestsTable } from "@/lib/stock-requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Requests per IP address per window. */
const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;

const BodySchema = z.object({
  kind: z.enum(["waitlist", "now"]),
  product_id: z.string().uuid(),
  qty: z.number().int().min(1).max(20),
  customer_name: z.string().trim().min(2).max(100),
  customer_phone: z.string().max(40).transform((v, ctx) => cleanPhone(v) ?? (ctx.addIssue({ code: "custom", message: "מספר הטלפון לא תקין" }), z.NEVER)),
  fulfillment: z.enum(["pickup", "delivery"]),
  stall_id: z.string().uuid().nullish(),
  note: z.string().max(300).nullish(),
});

/**
 * "רשימת המתנה" / "לבקש בכל זאת" for a sold-out bouquet (docs/stock-plan.md
 * §5.1). Always for this week's Friday; no payment. The customer manager answers.
 */
export async function POST(req: Request) {
  if (!SUPABASE_CONFIGURED) return NextResponse.json({ error: "המערכת אינה מוגדרת כרגע" }, { status: 503 });
  if (!rateLimit(`stock-request:${clientIp(req)}`, LIMIT, WINDOW_MS)) {
    return NextResponse.json({ error: "נשלחו הרבה בקשות בזמן קצר. נסו שוב בעוד כמה דקות." }, { status: 429 });
  }
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "חסרים פרטים בבקשה" }, { status: 400 });
  const body = parsed.data;

  try {
    const admin = createAdminClient();
    const { data: product } = await admin.from("products").select("id, title, is_active").eq("id", body.product_id).maybeSingle();
    if (!product || product.is_active === false) return NextResponse.json({ error: "הזר הזה לא זמין" }, { status: 400 });
    const settings = await getServerSettings();
    const friday = fridayOfWeek(currentBusinessWeek(settings).weekStart);
    const { error } = await admin.from("stock_requests").insert({
      kind: body.kind,
      for_friday: friday,
      product_id: product.id,
      product_title: String(product.title ?? ""),
      qty: body.qty,
      customer_name: body.customer_name,
      customer_phone: body.customer_phone,
      fulfillment: body.fulfillment,
      stall_id: body.fulfillment === "pickup" ? body.stall_id ?? null : null,
      note: body.note ?? null,
    });
    if (error) {
      if (missingRequestsTable(error)) {
        return NextResponse.json({ error: "עדיין אי אפשר לבקש דרך האתר. שלחו לנו וואטסאפ ונבדוק." }, { status: 503 });
      }
      console.error("stock-requests POST:", error);
      return NextResponse.json({ error: "שליחת הבקשה נכשלה. נסו שוב." }, { status: 500 });
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    console.error("stock-requests POST:", e);
    return NextResponse.json({ error: "שגיאת שרת" }, { status: 500 });
  }
}
