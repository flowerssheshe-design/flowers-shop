import { NextResponse } from "next/server";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedCron } from "@/lib/staff/owner/cron-auth";
import { runUnpaidReminder } from "@/lib/staff/ops/unpaid-server";
import { runPushReminders } from "@/lib/staff/marketing/push-reminders-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Sends the weekly push notifications that are due, and the managers' daily
 * reminder about orders waiting for a payment check. Called every hour by the
 * Netlify scheduled function (netlify/functions/push-reminders.mjs):
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://…/api/cron/push-reminders
 */
export async function POST(req: Request) {
  if (!isAuthorizedCron(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!SUPABASE_CONFIGURED) return NextResponse.json({ error: "not configured" }, { status: 503 });
  try {
    const admin = createAdminClient();
    // One failing must not stop the other.
    const unpaid = await runUnpaidReminder(admin).catch((e) => {
      console.error("[cron/push-reminders] unpaid:", e);
      return { waiting: 0, sent: 0, error: true };
    });
    return NextResponse.json({ ...(await runPushReminders(admin)), unpaid });
  } catch (e) {
    console.error("[cron/push-reminders]", e);
    return NextResponse.json({ error: "push reminders failed" }, { status: 500 });
  }
}
