"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { OrderConfirmation } from "@/components/OrderConfirmation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import type { Order, SessionUser } from "@/types";

/** The customer's order at its own address: the same page after a refresh or coming back from Bit. */
export function OrderPageView({
  order,
  pickup,
  user,
  token,
}: {
  order: Order;
  pickup: { name: string; location: string | null } | null;
  user: SessionUser | null;
  /** The order's own link. */
  token: string;
}) {
  const router = useRouter();
  // Back from Bit / WhatsApp: check again whether the order was approved.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [router]);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader cartCount={0} onCartClick={() => router.push("/")} user={user} hasSubmittedOrder />
      <main id="main">
        <OrderConfirmation order={order} pickup={pickup} paymentMethod={order.payment_method} joinToken={user ? undefined : token} />
      </main>
      <div className="print:hidden">
        <SiteFooter />
      </div>
    </div>
  );
}
