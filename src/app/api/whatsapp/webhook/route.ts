import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN } from "@/lib/constants";
import { lowerStatuses, parseWebhook, verifySignature } from "@/lib/whatsapp-webhook";
import { isOptOutText } from "@/lib/staff/marketing/consent";
import { optOutPhone } from "@/lib/staff/marketing/opt-out";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * WhatsApp Cloud API webhook. Register in Meta: App → WhatsApp → Configuration
 * → Callback URL https://<site>/api/whatsapp/webhook, Verify token =
 * WHATSAPP_VERIFY_TOKEN, and subscribe to the `messages` field.
 */

// Subscription handshake.
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  if (
    WHATSAPP_VERIFY_TOKEN &&
    q.get("hub.mode") === "subscribe" &&
    q.get("hub.verify_token") === WHATSAPP_VERIFY_TOKEN
  ) {
    return new NextResponse(q.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

// Inbound messages and delivery statuses.
export async function POST(req: NextRequest) {
  if (!WHATSAPP_APP_SECRET) {
    console.error("whatsapp webhook: WHATSAPP_APP_SECRET is not set; refusing unsigned events");
    return new NextResponse("Not configured", { status: 503 });
  }
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), WHATSAPP_APP_SECRET)) {
    return new NextResponse("Bad signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }

  const { messages, statuses } = parseWebhook(payload);
  if (messages.length === 0 && statuses.length === 0) return NextResponse.json({ ok: true });

  const admin = createAdminClient();
  try {
    if (messages.length > 0) {
      // Meta retries deliveries: the unique wa_message_id makes this idempotent.
      const { error } = await admin.from("whatsapp_messages").upsert(
        messages.map((m) => ({
          wa_message_id: m.waMessageId,
          direction: "in",
          phone: m.phone,
          profile_name: m.profileName,
          msg_type: m.type,
          body: m.body,
          raw: m.raw,
          created_at: m.createdAt,
        })),
        { onConflict: "wa_message_id", ignoreDuplicates: true },
      );
      if (error) throw error;

      // "הסר" stops advertisements at once. If it fails, Meta sends the message again.
      for (const m of messages) if (isOptOutText(m.body)) await optOutPhone(admin, m.phone);
    }

    for (const s of statuses) {
      const lower = lowerStatuses(s.status);
      const notAhead = lower.length
        ? `delivery_status.is.null,delivery_status.in.(${lower.join(",")})`
        : "delivery_status.is.null";
      const logUpdate: Record<string, unknown> = { delivery_status: s.status, delivery_updated_at: s.at };
      if (s.error) logUpdate.error = s.error;
      const a = await admin.from("message_log").update(logUpdate).eq("wa_message_id", s.waMessageId).or(notAhead);
      if (a.error) throw a.error;

      const msgUpdate: Record<string, unknown> = { status: s.status };
      if (s.error) msgUpdate.error = s.error;
      const b = await admin
        .from("whatsapp_messages")
        .update(msgUpdate)
        .eq("wa_message_id", s.waMessageId)
        .or(notAhead.replaceAll("delivery_status", "status"));
      if (b.error) throw b.error;
    }
  } catch (e) {
    // A non-200 makes Meta retry later (e.g. before migration 054 has run).
    console.error("whatsapp webhook error:", e);
    return new NextResponse("Error", { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
