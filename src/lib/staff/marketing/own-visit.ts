import { STAFF_SESSION_COOKIE, verifyToken } from "@/lib/signed-token";
import { readCookie } from "./ref-server";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * True for visits that are not customers: the local dev server, or someone
 * logged in to the staff area checking the site. These are not counted.
 */
export function isOwnVisit(request: Request, nodeEnv = process.env.NODE_ENV): boolean {
  if (nodeEnv !== "production") return true;
  if (LOCAL_HOSTS.has(new URL(request.url).hostname)) return true;
  const staff = verifyToken(readCookie(request, STAFF_SESSION_COOKIE));
  return staff?.k === "staff";
}
