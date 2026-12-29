import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { clientIp, rateLimit } from "@/lib/staff/marketing/rate-limit";
import { checkJoin, type JoinInput } from "@/lib/staff/join/join";
import { JOIN_CLOSED, missing064 } from "@/lib/staff/join/m064";
import { hashPin, verifyPin } from "@/lib/staff/pin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Sign-ups per IP address per window. */
const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;
/** With this many waiting, no more are taken: a bot can't bury the owner's list. */
const MAX_WAITING = 200;
const MAX_BODY = 4000;

const TOO_MANY = "נשלחו הרבה הרשמות בזמן קצר. נסו שוב בעוד כמה דקות.";
const FAILED = "ההרשמה לא נשלחה. נסו שוב.";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
/** The one answer for every sign-up that was fine: it never says whether the phone is known. */
const received = () => NextResponse.json({ ok: true });

/**
 * "רוצים לעבוד" (/join). Only leaves a sign-up for the owner to approve: it
 * makes no employee and gives no access. Employees are never read here, and
 * the code is kept only as a hash.
 */
export async function POST(req: Request) {
  if (!SUPABASE_CONFIGURED) return fail(JOIN_CLOSED, 503);
  if (!rateLimit(`join:${clientIp(req)}`, LIMIT, WINDOW_MS)) return fail(TOO_MANY, 429);

  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY) return fail(FAILED, 400);
  let body: (JoinInput & { website?: unknown }) | null = null;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(FAILED, 400);
  }
  const checked = checkJoin(body);
  if (!checked.ok) return fail(checked.error, 400);
  // A field people don't see: only a bot fills it in.
  if (body?.website) return received();
  const { pin, ...person } = checked.data;

  try {
    const admin = createAdminClient();
    const waiting = await admin.from("worker_applications").select("id", { count: "exact", head: true }).eq("status", "new");
    if (waiting.error) {
      // A HEAD request may fail without a code or message: ask again in a way that says why.
      const why = await admin.from("worker_applications").select("id").limit(1);
      if (missing064(waiting.error) || missing064(why.error)) return fail(JOIN_CLOSED, 503);
      console.error("join count:", waiting.error, why.error);
      return fail(FAILED, 500);
    }
    if ((waiting.count ?? 0) >= MAX_WAITING) return fail(TOO_MANY, 429);

    const { error } = await admin.from("worker_applications").insert({ ...person, pin_hash: await hashPin(pin) });
    if (error?.code === "23505") {
      // Someone with this phone is already waiting. The same code: the same person, sent twice.
      // Another code: we can't tell whose phone it is, so neither code is kept, and the owner
      // talks to them and adds them by hand. The answer here is the same either way.
      const { data: first } = await admin.from("worker_applications").select("id, pin_hash").eq("phone", person.phone).eq("status", "new").maybeSingle();
      if (first?.pin_hash && !(await verifyPin(pin, String(first.pin_hash)))) {
        await admin.from("worker_applications").update({ pin_hash: null }).eq("id", first.id).eq("status", "new");
      }
    } else if (error) {
      if (missing064(error)) return fail(JOIN_CLOSED, 503);
      console.error("join insert:", error);
      return fail(FAILED, 500);
    }
    return received();
  } catch (e) {
    console.error("join:", e);
    return fail(FAILED, 500);
  }
}
