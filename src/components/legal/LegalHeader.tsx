"use client";

import { useRouter } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import type { SessionUser } from "@/types";

/** The shop header on the text pages; the cart button goes back to the shop. */
export function LegalHeader({ user }: { user: SessionUser | null }) {
  const router = useRouter();
  return <SiteHeader cartCount={0} onCartClick={() => router.push("/#store")} user={user} />;
}
