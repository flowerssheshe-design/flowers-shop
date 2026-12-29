import { NextResponse } from "next/server";
import { getSessionUser, getUserOrderStats } from "@/lib/auth";
import type { Customer } from "@/lib/customer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The signed-in customer and their discount, for the home page (which is the same for everyone). */
export async function GET() {
  const user = await getSessionUser();
  const stats = user ? await getUserOrderStats(user.id) : null;
  const body: Customer = {
    user,
    qualifies: stats?.qualifies ?? false,
    discountPercent: stats?.discountPercent ?? 0,
    completedCount: stats?.completedCount ?? 0,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
