import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { timingSafeEqual, createHash } from "node:crypto";
import { COURIER_PIN } from "@/lib/constants";
import {
  ADMIN_AUTH_COOKIE,
  COURIER_AUTH_COOKIE,
  MISSING_SECRET_MESSAGE,
  STAFF_SESSION_COOKIE,
  STAFF_TOKEN_TTL_SECONDS,
  STALL_AUTH_COOKIE,
  grantsAdmin,
  grantsCourier,
  grantsStall,
  verifyToken,
  type TokenPayload,
} from "@/lib/signed-token";

export {
  ADMIN_AUTH_COOKIE,
  STALL_AUTH_COOKIE,
  COURIER_AUTH_COOKIE,
  STAFF_SESSION_COOKIE,
};

async function readCookie(name: string): Promise<string | undefined> {
  try {
    const store = await cookies();
    return store.get(name)?.value;
  } catch {
    // cookies() may be unavailable in some edge runtimes.
    return undefined;
  }
}

/** Verified token from a cookie, or null. Legacy cookies must carry the matching kind. */
async function readToken(name: string, expectedKind: TokenPayload["k"]): Promise<TokenPayload | null> {
  const p = verifyToken(await readCookie(name));
  return p && p.k === expectedKind ? p : null;
}

function staffToken(): Promise<TokenPayload | null> {
  return readToken(STAFF_SESSION_COOKIE, "staff");
}

export async function hasAdminAccess(): Promise<boolean> {
  return grantsAdmin(await readToken(ADMIN_AUTH_COOKIE, "admin")) || grantsAdmin(await staffToken());
}

export async function hasStallAccess(): Promise<boolean> {
  return grantsStall(await readToken(STALL_AUTH_COOKIE, "stall")) || grantsStall(await staffToken());
}

export async function hasCourierAccess(): Promise<boolean> {
  return grantsCourier(await readToken(COURIER_AUTH_COOKIE, "courier")) || grantsCourier(await staffToken());
}

export async function requireAdmin(): Promise<NextResponse | null> {
  if (await hasAdminAccess()) return null;
  return NextResponse.json({ error: "נדרשת הזדהות מנהל" }, { status: 401 });
}

export async function requireStall(): Promise<NextResponse | null> {
  if (await hasStallAccess()) return null;
  return NextResponse.json({ error: "נדרשת הזדהות דוכן" }, { status: 401 });
}

export async function requireCourier(): Promise<NextResponse | null> {
  if (await hasCourierAccess()) return null;
  return NextResponse.json({ error: "נדרשת הזדהות שליח" }, { status: 401 });
}

export async function requireAdminOrStall(): Promise<NextResponse | null> {
  if ((await hasAdminAccess()) || (await hasStallAccess())) return null;
  return NextResponse.json(
    { error: "נדרשת הזדהות מנהל או דוכן" },
    { status: 401 },
  );
}

export async function requireAdminOrCourier(): Promise<NextResponse | null> {
  if ((await hasAdminAccess()) || (await hasCourierAccess())) return null;
  return NextResponse.json(
    { error: "נדרשת הזדהות מנהל או שליח" },
    { status: 401 },
  );
}

/** Constant-time string comparison (hashing first so lengths always match). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Courier access via cookie, or via the `x-courier-passcode` header — the header
 * is only honoured when COURIER_PIN is configured (non-empty).
 */
export async function requireCourierOrPasscode(req: Request): Promise<NextResponse | null> {
  if (await hasCourierAccess()) return null;
  const pin = (COURIER_PIN ?? "").trim();
  const header = req.headers.get("x-courier-passcode") ?? "";
  if (pin.length > 0 && header.length > 0 && safeEqual(header, pin)) return null;
  return NextResponse.json({ error: "נדרש זיהוי שליח" }, { status: 401 });
}

export function staffSecretMissingResponse(): NextResponse {
  return NextResponse.json({ error: MISSING_SECRET_MESSAGE }, { status: 503 });
}

export const STAFF_COOKIE_OPTIONS = {
  path: "/",
  maxAge: STAFF_TOKEN_TTL_SECONDS,
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};
