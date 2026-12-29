import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OrderPageView } from "@/components/OrderPageView";
import { getSessionUser } from "@/lib/auth";
import { loadOrderView } from "@/lib/order-view";

export const dynamic = "force-dynamic";

// The link itself is the key to the order: keep it out of search engines and
// out of the address other sites (Bit, WhatsApp) see.
export const metadata: Metadata = {
  title: "ההזמנה שלי · לתת מהלב",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [view, user] = await Promise.all([loadOrderView(token), getSessionUser()]);
  if (!view) notFound();
  return <OrderPageView order={view.order} pickup={view.pickup} user={user} token={token} />;
}
