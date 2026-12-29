import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";

/** A page with one message and a way back (not found, an old order link). */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main id="main" className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <Image src="/lev-mark.svg" alt="" aria-hidden="true" width={72} height={72} unoptimized className="h-[72px] w-[72px]" />
        <h1 className="brand-serif text-3xl font-bold text-primary">{title}</h1>
        <p className="max-w-sm text-muted-foreground">{children}</p>
        <Link
          href="/"
          className="mt-2 inline-flex min-h-12 items-center rounded-full bg-primary px-8 font-medium text-primary-foreground hover:bg-primary/90"
        >
          לחנות
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}
