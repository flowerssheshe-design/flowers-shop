import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { notConfigured, serverError } from "@/lib/staff/owner/api";
import { loadStallStats } from "@/lib/staff/owner/stall-stats-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The owner's "דוכנים": every stall over the last ?weeks=1..26 Fridays (default 4), or one Friday ?back=0..25 weeks ago. */
export async function GET(req: Request) {
  const guard = await requireStaff("summary");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const asked = Number(new URL(req.url).searchParams.get("weeks") ?? 4);
  const weeks = Number.isInteger(asked) && asked >= 1 && asked <= 26 ? asked : 4;
  const backParam = new URL(req.url).searchParams.get("back");
  const backNum = backParam === null ? NaN : Number(backParam);
  const back = Number.isInteger(backNum) && backNum >= 0 && backNum <= 25 ? backNum : null;
  try {
    return NextResponse.json(await loadStallStats(createAdminClient(), back === null ? weeks : 1, new Date(), back));
  } catch (e) {
    return serverError("summary stalls", e);
  }
}
