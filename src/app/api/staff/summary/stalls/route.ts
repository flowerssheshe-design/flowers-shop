import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff/guard";
import { notConfigured, serverError } from "@/lib/staff/owner/api";
import { loadStallStats } from "@/lib/staff/owner/stall-stats-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The owner's "דוכנים": every stall over the last ?weeks=1..26 Fridays (default 4). */
export async function GET(req: Request) {
  const guard = await requireStaff("summary");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const asked = Number(new URL(req.url).searchParams.get("weeks") ?? 4);
  const weeks = Number.isInteger(asked) && asked >= 1 && asked <= 26 ? asked : 4;
  try {
    return NextResponse.json(await loadStallStats(createAdminClient(), weeks));
  } catch (e) {
    return serverError("summary stalls", e);
  }
}
