import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek, israelTimeToDate } from "@/lib/staff/week";

/**
 * A stall opened in a past week and never closed is marked closed once the new
 * week starts, so next Friday its seller gets the opening count again and the
 * website doesn't call it open. The closing numbers themselves aren't touched.
 */
export async function closeForgottenStalls(admin: ReturnType<typeof createAdminClient>, now: Date = new Date()): Promise<void> {
  const { weekStart } = currentBusinessWeek(await getServerSettings(), now);
  const { error } = await admin
    .from("stalls")
    .update({ is_open: false })
    .eq("is_open", true)
    .or(`opened_at.is.null,opened_at.lt."${israelTimeToDate(weekStart, 0).toISOString()}"`);
  // Before migration 049 there is no opened_at: nothing to do.
  if (error) console.error("close forgotten stalls:", error.message);
}
