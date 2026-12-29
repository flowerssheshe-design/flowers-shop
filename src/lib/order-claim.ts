import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { readOrderLinkToken } from "@/lib/order-link";

/**
 * A guest signed up (or in) from their order's own page: the order joins the
 * account, so it counts for the regulars' discount. The page's link is the key
 * to the order; an order that already belongs to someone never moves.
 */
export async function claimOrder(admin: ReturnType<typeof createAdminClient>, userId: string, token: string | null | undefined): Promise<void> {
  const id = readOrderLinkToken(token);
  if (!id) return;
  try {
    const { error } = await admin.from("orders").update({ user_id: userId }).eq("id", id).is("user_id", null);
    if (error) console.error("claim order:", error.message);
  } catch (e) {
    console.error("claim order:", e);
  }
}
