"use client";

import { useEffect, useState } from "react";
import { Storefront } from "@/components/Storefront";
import { GUEST, SIGNED_OUT_EVENT, type Customer } from "@/lib/customer";
import type { Product } from "@/types";

// Kept while moving between pages, so coming back shows the customer at once.
let known: Customer | null = null;
if (typeof window !== "undefined") {
  window.addEventListener(SIGNED_OUT_EVENT, () => {
    known = null;
  });
}

/**
 * The home page is ready in advance and the same for everyone; who the customer
 * is (name, discount) comes right after it. Orders are priced on the server anyway.
 */
export function HomeStorefront({ products: ready, stock }: { products: Product[]; stock: unknown }) {
  const [products, setProducts] = useState(ready);
  const [customer, setCustomer] = useState<Customer>(() => known ?? GUEST);

  // The ready page can be a little old: the prices of right now replace it.
  useEffect(() => {
    let gone = false;
    setProducts(ready);
    fetch("/api/products", { cache: "no-store" })
      .then(async (res) => {
        const now = res.ok ? ((await res.json()) as { products?: Product[] }).products : null;
        if (!gone && now?.length && JSON.stringify(now) !== JSON.stringify(ready)) setProducts(now);
      })
      .catch((e) => console.error("Failed to load products:", e));
    return () => {
      gone = true;
    };
  }, [ready]);

  useEffect(() => {
    let gone = false;
    const show = (c: Customer) => {
      known = c;
      if (!gone) setCustomer(c);
    };
    const signedOut = () => show(GUEST);
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    fetch("/api/account/me", { cache: "no-store" })
      .then(async (res) => {
        if (res.ok) show((await res.json()) as Customer);
      })
      .catch((e) => console.error("Failed to load customer:", e));
    return () => {
      gone = true;
      window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
    };
  }, []);

  return (
    <Storefront
      products={products}
      user={customer.user}
      qualifiesForMember={customer.qualifies}
      discountPercent={customer.discountPercent}
      completedOrderCount={customer.completedCount}
      initialStock={stock}
    />
  );
}
