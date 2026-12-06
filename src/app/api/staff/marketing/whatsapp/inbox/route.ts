import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { isMissingSchema } from "@/lib/staff/marketing/data";
import { ML } from "@/lib/staff/marketing/labels";
import { toIntlPhone } from "@/lib/staff/marketing/segments";
import { whatsappConfigured } from "@/lib/staff/marketing/whatsapp-send";
import { sendWhatsAppText, truncateWhatsAppBody } from "@/lib/whatsapp";
import { canReplyFreely } from "@/lib/whatsapp-webhook";

export const dynamic = "force-dynamic";

const COLS = "id, wa_message_id, direction, phone, profile_name, msg_type, body, status, error, read_at, created_at";

type Row = {
  id: string;
  direction: "in" | "out";
  phone: string;
  profile_name: string | null;
  body: string | null;
  status: string | null;
  read_at: string | null;
  created_at: string;
};

const NO_TABLE = "תיבת ההודעות עוד לא קיימת (צריך להריץ את מיגרציה 054).";

/** Customer names by international phone, from registered profiles. */
async function namesByPhone(admin: ReturnType<typeof createAdminClient>, phones: string[]) {
  const out = new Map<string, string>();
  if (phones.length === 0) return out;
  const { data } = await admin.from("profiles").select("full_name, phone").not("phone", "is", null);
  const wanted = new Set(phones);
  for (const p of (data ?? []) as { full_name: string | null; phone: string | null }[]) {
    const intl = toIntlPhone(p.phone);
    if (intl && wanted.has(intl) && p.full_name) out.set(intl, p.full_name);
  }
  return out;
}

/**
 * GET            → conversation list (latest message per phone, unread count)
 * GET ?phone=972… → that conversation's messages; marks inbound ones as read
 */
export async function GET(req: NextRequest) {
  const guard = await requireStaff("marketing_whatsapp");
  if (!guard.ok) return guard.response;
  const admin = createAdminClient();
  const phone = req.nextUrl.searchParams.get("phone");

  try {
    if (phone) {
      const { data, error } = await admin
        .from("whatsapp_messages")
        .select(COLS)
        .eq("phone", phone)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      const rows = ((data ?? []) as Row[]).reverse();
      await admin
        .from("whatsapp_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("phone", phone)
        .eq("direction", "in")
        .is("read_at", null);
      const lastIn = [...rows].reverse().find((r) => r.direction === "in");
      return NextResponse.json({
        messages: rows,
        canReply: canReplyFreely(lastIn?.created_at),
        configured: whatsappConfigured(),
      });
    }

    const { data, error } = await admin
      .from("whatsapp_messages")
      .select(COLS)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw error;
    const convs = new Map<
      string,
      { phone: string; name: string | null; last: string; lastAt: string; lastDirection: string; unread: number; lastInboundAt: string | null }
    >();
    for (const r of (data ?? []) as Row[]) {
      let c = convs.get(r.phone);
      if (!c) {
        c = { phone: r.phone, name: null, last: r.body ?? "", lastAt: r.created_at, lastDirection: r.direction, unread: 0, lastInboundAt: null };
        convs.set(r.phone, c);
      }
      if (r.direction === "in") {
        if (!c.name && r.profile_name) c.name = r.profile_name;
        if (!c.lastInboundAt) c.lastInboundAt = r.created_at;
        if (!r.read_at) c.unread += 1;
      }
    }
    const list = [...convs.values()];
    const names = await namesByPhone(admin, list.map((c) => c.phone));
    for (const c of list) c.name = names.get(c.phone) ?? c.name;
    return NextResponse.json({ conversations: list });
  } catch (e) {
    if (isMissingSchema(e)) return NextResponse.json({ error: NO_TABLE }, { status: 503 });
    console.error("whatsapp inbox error:", e);
    return NextResponse.json({ error: "טעינת ההודעות נכשלה. נסו שוב." }, { status: 500 });
  }
}

const replySchema = z.object({
  phone: z.string().regex(/^\d{8,15}$/),
  text: z.string().trim().min(1).max(4096),
});

/** Free-text reply, allowed only within 24h of the customer's last message. */
export async function POST(req: NextRequest) {
  const guard = await requireStaff("marketing_whatsapp");
  if (!guard.ok) return guard.response;
  const parsed = replySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "חסר טלפון או טקסט" }, { status: 400 });
  const { phone, text } = parsed.data;
  if (!whatsappConfigured()) return NextResponse.json({ error: ML.whatsappNotConfiguredError }, { status: 503 });

  const admin = createAdminClient();
  try {
    const { data: lastIn, error } = await admin
      .from("whatsapp_messages")
      .select("created_at")
      .eq("phone", phone)
      .eq("direction", "in")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!canReplyFreely((lastIn as { created_at: string } | null)?.created_at)) {
      return NextResponse.json(
        { error: "עברו יותר מ-24 שעות מההודעה האחרונה של הלקוח. אפשר לשלוח לו רק תבנית מאושרת (בלשונית שליחה)." },
        { status: 409 },
      );
    }

    const body = truncateWhatsAppBody(text);
    const res = await sendWhatsAppText(phone, body);
    const { data: row } = await admin
      .from("whatsapp_messages")
      .insert({
        wa_message_id: res.id ?? null,
        direction: "out",
        phone,
        msg_type: "text",
        body,
        status: res.ok ? "sent" : "failed",
        error: res.ok ? null : (res.error ?? null),
        sent_by: guard.session.employee.id,
      })
      .select(COLS)
      .single();
    if (!res.ok) return NextResponse.json({ error: `השליחה נכשלה: ${res.error ?? ""}`.trim(), message: row }, { status: 502 });
    return NextResponse.json({ message: row });
  } catch (e) {
    if (isMissingSchema(e)) return NextResponse.json({ error: NO_TABLE }, { status: 503 });
    console.error("whatsapp reply error:", e);
    return NextResponse.json({ error: "השליחה נכשלה. נסו שוב." }, { status: 500 });
  }
}
