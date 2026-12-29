// The customer's own link to one order: /order/<id + signature>. Guests have no
// account, so the link is the only key: it can't be guessed or changed
// (HMAC-SHA256), and the page itself stops showing old orders.
import { createHmac, timingSafeEqual } from "node:crypto";
import { getSessionSecret } from "@/lib/signed-token-shared";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_LEN = 22; // 16 bytes, base64url
const SIG_LEN = 22;

/** How long after it was made an order can still be opened by its link. */
export const ORDER_LINK_DAYS = 90;

function sign(secret: string, id: string): Buffer {
  // The prefix keeps this apart from the staff session signatures.
  return createHmac("sha256", secret).update(`order-link:v1:${id}`).digest().subarray(0, 16);
}

/** The link's last part, or null when the server has no secret. */
export function orderLinkToken(orderId: string): string | null {
  const secret = getSessionSecret();
  const id = orderId.toLowerCase();
  if (!secret || !UUID_RE.test(id)) return null;
  return Buffer.from(id.replace(/-/g, ""), "hex").toString("base64url") + sign(secret, id).toString("base64url");
}

/** The order id a link opens, or null when it is not ours. */
export function readOrderLinkToken(token: string | null | undefined): string | null {
  const secret = getSessionSecret();
  if (!secret || typeof token !== "string" || !/^[A-Za-z0-9_-]+$/.test(token) || token.length !== ID_LEN + SIG_LEN) return null;
  const hex = Buffer.from(token.slice(0, ID_LEN), "base64url").toString("hex");
  if (hex.length !== 32) return null;
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const given = Buffer.from(token.slice(ID_LEN), "base64url");
  const expected = sign(secret, id);
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}

export function orderLinkExpired(createdAt: string, now: Date = new Date()): boolean {
  const at = new Date(createdAt).getTime();
  return !Number.isFinite(at) || now.getTime() - at > ORDER_LINK_DAYS * 24 * 60 * 60 * 1000;
}
