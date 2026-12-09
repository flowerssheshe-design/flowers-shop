import { Suspense } from "react";
import { Storefront } from "@/components/Storefront";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser, getUserOrderStats } from "@/lib/auth";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { PUBLIC_PRODUCT_COLUMNS } from "@/lib/public-product";
import type { Product } from "@/types";

export const dynamic = "force-dynamic";

async function loadProducts(): Promise<Product[]> {
  if (!SUPABASE_CONFIGURED) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("products")
      .select(PUBLIC_PRODUCT_COLUMNS)
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    if (error) {
      console.error("Failed to load products:", error.message);
      return [];
    }
    // Bouquets made by the supply runner stay off the website until a manager turns them on.
    return ((data as unknown as Product[]) ?? []).filter((p) => p.show_on_site !== false);
  } catch (e) {
    console.error(e);
    return [];
  }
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
  const [products, user, stock] = await Promise.all([
    loadProducts(),
    getSessionUser(),
    loadStock(),
  ]);

  let qualifies = false;
  let completedCount = 0;
  let discountPercent = 0;
  if (user) {
    const stats = await getUserOrderStats(user.id);
    qualifies = stats.qualifies;
    completedCount = stats.completedCount;
    discountPercent = stats.discountPercent;
  }

  return (
    <Suspense fallback={null}>
      <Storefront
        products={products}
        user={user}
        qualifiesForMember={qualifies}
        discountPercent={discountPercent}
        completedOrderCount={completedCount}
        initialStock={stock}
      />
    </Suspense>
  );
}
