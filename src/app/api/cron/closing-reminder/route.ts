import { NextResponse } from "next/server";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedCron } from "@/lib/staff/owner/cron-auth";
import { runClosingReminders } from "@/lib/staff/work/closing-reminder-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Friday: reminds the sellers of a stall that is open past its closing time. Called by netlify/functions/closing-reminder.mjs. */
export async function POST(req: Request) {
  if (!isAuthorizedCron(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!SUPABASE_CONFIGURED) return NextResponse.json({ error: "not configured" }, { status: 503 });
  try {
    return NextResponse.json(await runClosingReminders(createAdminClient()));
  } catch (e) {
    console.error("[cron/closing-reminder]", e);
    return NextResponse.json({ error: "closing reminder failed" }, { status: 500 });
  }
}
