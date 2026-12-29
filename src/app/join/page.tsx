import type { Metadata } from "next";
import Image from "next/image";
import { JoinForm } from "@/components/join/JoinForm";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { SHOP_NAME } from "@/lib/shop";
import { JOIN_CLOSED, missing064 } from "@/lib/staff/join/m064";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `רוצים לעבוד איתנו? | ${SHOP_NAME}`,
  description: "נרשמים לעבודה בימי שישי. זה לוקח דקה.",
  // Sent by the owner to people they know, not for search engines.
  robots: { index: false, follow: false },
};

/** False only when migration 064 surely wasn't run; anything else is answered when the form is sent. */
async function signupOpen(): Promise<boolean> {
  if (!SUPABASE_CONFIGURED) return false;
  try {
    const { error } = await createAdminClient().from("worker_applications").select("id").limit(1);
    return !missing064(error);
  } catch (e) {
    console.error("join page:", e);
    return true;
  }
}

/** "רוצים לעבוד": open to everyone, no login. In the shop's own colors. */
export default async function JoinPage() {
  const open = await signupOpen();
  return (
    <main id="main" className="mx-auto w-full max-w-sm px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-5">
      <header className="mb-4 flex items-center gap-3">
        <Image src="/lev-mark.svg" alt="" aria-hidden="true" width={48} height={48} unoptimized className="h-12 w-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="brand-serif text-2xl font-bold leading-tight text-primary">רוצים לעבוד איתנו?</h1>
          <p className="text-sm text-muted-foreground">{SHOP_NAME}</p>
        </div>
      </header>
      {open ? <JoinForm /> : <p className="py-6 text-lg">{JOIN_CLOSED}</p>}
    </main>
  );
}
