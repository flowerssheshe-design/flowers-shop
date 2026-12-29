import { Suspense } from "react";
import { HomeStorefront } from "@/components/HomeStorefront";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { PUBLIC_PRODUCT_COLUMNS } from "@/lib/public-product";
import type { Product } from "@/types";

/**
 * The page is kept ready and sent at once, then renewed in the background (the
 * database is far away, so building it per visit took seconds). It is the same
 * for everyone: the customer and the newest stock load right after it, and
 * changing a bouquet renews it at once (refreshStorefront).
 */
export const dynamic = "force-static";
export const revalidate = 20;

/** Throws when the bouquets can't be read, so the last good page stays up. */
async function loadProducts(): Promise<Product[]> {
  if (!SUPABASE_CONFIGURED) return [];
  const { data, error } = await createAdminClient()
    .from("products")
    .select(PUBLIC_PRODUCT_COLUMNS)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) {
    console.error("Failed to load products:", error.message);
    // While the site is being built there is no earlier page to keep.
    if (process.env.NEXT_PHASE === "phase-production-build") return [];
    throw new Error("storefront products");
  }
  // Bouquets made by the supply runner stay off the website until a manager turns them on.
  return ((data as unknown as Product[]) ?? []).filter((p) => p.show_on_site !== false);
}

/**
 * The stock and the part of the week, sent with the page: the same answer the
 * storefront gets from /api/inventory (same handler, in this process), so the
 * cards don't first show the wrong part of the week. null = the client fetches it.
 */
async function loadStock(): Promise<unknown> {
  if (!SUPABASE_CONFIGURED) return null;
  try {
    const { GET } = await import("@/app/api/inventory/route");
    const res = await GET();
    return res.ok ? await res.json() : null;
  } catch (e) {
    console.error("storefront stock preload:", e);
    return null;
  }
}

export default async function HomePage() {
  const [products, stock] = await Promise.all([loadProducts(), loadStock()]);
  return (
    <Suspense fallback={null}>
      <HomeStorefront products={products} stock={stock} />
    </Suspense>
  );
}
