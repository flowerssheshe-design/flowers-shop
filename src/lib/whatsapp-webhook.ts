import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pure helpers for the WhatsApp Cloud API webhook (/api/whatsapp/webhook).
 * Payload shape: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components
 */

/** Checks Meta's `X-Hub-Signature-256: sha256=<hex>` against the raw body. */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(header.slice("sha256=".length), "hex");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type InboundMessage = {
  waMessageId: string;
  phone: string;
  profileName: string | null;
  type: string;
  body: string;
  createdAt: string;
  raw: unknown;
};

export type DeliveryStatus = "sent" | "delivered" | "read" | "failed";

export type StatusUpdate = {
  waMessageId: string;
  status: DeliveryStatus;
  phone: string | null;
  at: string;
  error: string | null;
};

/** Delivery statuses only move forward: a late "delivered" must not undo "read". */
export const STATUS_RANK: Record<DeliveryStatus, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

/** Statuses that a new status may overwrite. */
export function lowerStatuses(s: DeliveryStatus): DeliveryStatus[] {
  return (Object.keys(STATUS_RANK) as DeliveryStatus[]).filter((k) => STATUS_RANK[k] < STATUS_RANK[s]);
}

const TYPE_LABELS: Record<string, string> = {
  image: "📷 תמונה",
  video: "🎥 סרטון",
  audio: "🎤 הודעה קולית",
  voice: "🎤 הודעה קולית",
  document: "📄 מסמך",
  sticker: "מדבקה",
  location: "📍 מיקום",
  contacts: "איש קשר",
  reaction: "תגובה",
};

type Json = Record<string, any>;

/** A readable line for the inbox, whatever the message type. */
export function messageText(m: Json): string {
  switch (m?.type) {
    case "text":
      return String(m.text?.body ?? "");
    case "button":
      return String(m.button?.text ?? "");
    case "interactive":
      return String(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "");
    case "reaction":
      return `תגובה: ${m.reaction?.emoji ?? ""}`.trim();
    case "location": {
      const name = m.location?.name || m.location?.address;
      return name ? `📍 ${name}` : TYPE_LABELS.location;
    }
    default: {
      const label = TYPE_LABELS[m?.type] ?? "הודעה מסוג שלא נתמך";
      const caption = m?.[m?.type]?.caption;
      return caption ? `${label}: ${caption}` : label;
    }
  }
}

function isoFromUnix(ts: unknown): string {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : new Date().toISOString();
}

/** Extracts inbound messages and delivery statuses from one webhook POST. */
export function parseWebhook(payload: unknown): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  const p = payload as Json;
  if (p?.object !== "whatsapp_business_account" || !Array.isArray(p.entry)) return { messages, statuses };

  for (const entry of p.entry) {
    for (const change of entry?.changes ?? []) {
      if (change?.field !== "messages") continue;
      const value = change.value ?? {};
      const names = new Map<string, string>();
      for (const c of value.contacts ?? []) {
        if (c?.wa_id && c?.profile?.name) names.set(String(c.wa_id), String(c.profile.name));
      }
      for (const m of value.messages ?? []) {
        if (!m?.id || !m?.from) continue;
        const phone = String(m.from);
        messages.push({
          waMessageId: String(m.id),
          phone,
          profileName: names.get(phone) ?? null,
          type: String(m.type ?? "unknown"),
          body: messageText(m),
          createdAt: isoFromUnix(m.timestamp),
          raw: m,
        });
      }
      for (const s of value.statuses ?? []) {
        if (!s?.id || !(s.status in STATUS_RANK)) continue;
        const err = s.errors?.[0];
        statuses.push({
          waMessageId: String(s.id),
          status: s.status as DeliveryStatus,
          phone: s.recipient_id ? String(s.recipient_id) : null,
          at: isoFromUnix(s.timestamp),
          error: err ? String(err.error_data?.details || err.message || err.title || err.code) : null,
        });
      }
    }
  }
  return { messages, statuses };
}

/** Free-form replies are allowed only within 24h of the customer's last message. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function canReplyFreely(lastInboundAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastInboundAt) return false;
  const t = Date.parse(lastInboundAt);
  return Number.isFinite(t) && now - t < REPLY_WINDOW_MS;
}
