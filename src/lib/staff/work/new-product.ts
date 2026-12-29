import "server-only";
import type { Admin } from "./server";

/**
 * A new bouquet that came from the supplier. It sells at the stalls right away
 * but stays off the website until the owner turns it on and adds a picture.
 */
export async function createStallProduct(
  admin: Admin,
  v: { title: string; description?: string; price: number; cost: number },
): Promise<{ ok: true; product: { id: string; title: string } } | { ok: false; error: string; status: number }> {
  const { data: last } = await admin.from("products").select("sort_order").order("sort_order", { ascending: false }).limit(1);
  const { data, error } = await admin
    .from("products")
    .insert({
      title: v.title,
      description: v.description || null,
      price_standard: v.price,
      price_member: v.price,
      cost_price: v.cost,
      image_url: null,
      image_urls: [],
      is_active: true,
      show_on_site: false,
      sort_order: (Number(last?.[0]?.sort_order) || 0) + 1,
    })
    .select("id, title")
    .single();
  if (error || !data) {
    console.error("createStallProduct:", error);
    return /show_on_site/.test(error?.message ?? "")
      ? { ok: false, error: "צריך להריץ את מיגרציה 046 לפני שמוסיפים זרים מכאן.", status: 409 }
      : { ok: false, error: "יצירת הזר נכשלה. נסו שוב.", status: 500 };
  }
  return { ok: true, product: { id: String(data.id), title: String(data.title) } };
}
