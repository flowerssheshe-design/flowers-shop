import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { ownLinkSlug } from "./own-link";

type Admin = ReturnType<typeof createAdminClient>;
type LinkRow = { id: string; slug: string; is_active: boolean };

/**
 * A worker's own links, and the one to share. Makes it when they have none.
 * `off`: they had one and the owner switched it off, so no new one is made.
 * Before migration 060 there is nothing: an empty answer.
 */
export async function ownLinkFor(
  admin: Admin,
  e: { id: string; full_name: string },
  /** False = only look (for an owner). */
  make = true,
): Promise<{ ids: string[]; slug: string | null; off: boolean }> {
  const read = async () => {
    const { data, error } = await admin.from("tracking_links").select("id, slug, is_active").eq("employee_id", e.id).order("created_at");
    if (error) {
      if (/employee_id/.test(error.message ?? "")) return null;
      throw error;
    }
    return (data ?? []) as LinkRow[];
  };
  const view = (rows: LinkRow[]) => {
    const on = rows.find((r) => r.is_active);
    return { ids: rows.map((r) => String(r.id)), slug: on ? String(on.slug) : null, off: rows.length > 0 && !on };
  };

  const rows = await read();
  if (rows === null) return { ids: [], slug: null, off: false };
  if (rows.length > 0 || !make) return view(rows);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { error } = await admin.from("tracking_links").insert({
      name: `הקישור של ${e.full_name}`,
      slug: ownLinkSlug(e.id, attempt),
      source: "עובד",
      employee_id: e.id,
    });
    if (error && error.code !== "23505") throw error;
    // The code is taken: by someone else (try the next one), or by this worker's page open twice at once.
    const now = (await read()) ?? [];
    if (now.length > 0) return view(now);
  }
  console.error("worker link: no free code for", e.id);
  return { ids: [], slug: null, off: false };
}
