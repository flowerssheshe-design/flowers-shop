import { Children, isValidElement, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { LegalHeader } from "./LegalHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { ACCESSIBILITY_PATH, LEGAL_UPDATED, PRIVACY_PATH, TERMS_PATH, type SellerDetail } from "@/lib/shop";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/types";

const PAGES = [
  { href: TERMS_PATH, label: "תנאי הזמנה" },
  { href: PRIVACY_PATH, label: "פרטיות" },
  { href: ACCESSIBILITY_PATH, label: "נגישות" },
];

/** One short fact at the top; a tap goes to the section with the full text. */
export type LegalFact = { icon: LucideIcon; title: string; text: string; href: string };

type SectionProps = {
  id: string;
  title: string;
  icon: LucideIcon;
  /** The section people come for (cancelling): on a warm background. */
  highlight?: boolean;
  children: ReactNode;
};

/** Shell of the terms, privacy and accessibility pages: tabs, short facts, a table of contents, the text. */
export function LegalPage({
  path,
  title,
  intro,
  facts = [],
  user,
  children,
}: {
  path: string;
  title: string;
  intro: string;
  facts?: LegalFact[];
  user: SessionUser | null;
  children: ReactNode;
}) {
  const toc = Children.toArray(children).flatMap((c) =>
    isValidElement<SectionProps>(c) && c.props.id ? [{ id: c.props.id, title: c.props.title }] : [],
  );
  const tocLinks = (
    <ul>
      {toc.map((t) => (
        <li key={t.id}>
          <a href={`#${t.id}`} className="flex min-h-11 items-center rounded-lg px-3 text-foreground/80 hover:bg-accent hover:text-primary lg:min-h-9">
            {t.title}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <LegalHeader user={user} />
      <main id="main" className="bg-background">
        <div className="border-b border-gold/30 bg-cream/60">
          <div className="container max-w-5xl pt-8 sm:pt-10">
            <h1 className="brand-serif text-3xl font-bold text-primary sm:text-4xl">{title}</h1>
            <p className="mt-2 max-w-xl text-foreground/80">{intro}</p>
            <nav aria-label="דפי מידע" className="mt-5">
              <ul className="flex gap-1">
                {PAGES.map((p) => {
                  const on = p.href === path;
                  return (
                    <li key={p.href}>
                      <Link
                        href={p.href}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "inline-flex min-h-11 items-center border-b-2 px-3 text-sm",
                          on ? "border-primary font-semibold text-primary" : "border-transparent text-foreground/70 hover:text-primary",
                        )}
                      >
                        {p.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>
        </div>

        <div className="container max-w-5xl py-6 sm:py-8">
          {facts.length > 0 && (
            <ul aria-label="בקצרה" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {facts.map((f) => (
                <li key={f.title}>
                  <a
                    href={f.href}
                    className="flex h-full flex-col items-start gap-2 rounded-2xl border border-primary/15 bg-card p-3.5 sm:flex-row sm:gap-3 sm:p-4 transition hover:border-primary/40"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-primary">
                      <f.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-primary">{f.title}</span>
                      <span className="block text-sm leading-snug text-foreground/80">{f.text}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}

          <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-8">
            {/* Phone: folded. Computer: stays beside the text. */}
            <details className="group rounded-2xl border border-primary/15 bg-card lg:hidden">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between rounded-2xl px-4 font-medium [&::-webkit-details-marker]:hidden">
                מה יש בדף
                <ChevronDown className="h-4 w-4 text-primary transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <nav aria-label="תוכן הדף" className="border-t border-primary/10 p-2 text-sm">
                {tocLinks}
              </nav>
            </details>
            <nav aria-label="תוכן הדף" className="sticky top-28 hidden text-sm lg:block">
              <p className="px-3 pb-1 text-muted-foreground">מה יש בדף</p>
              {tocLinks}
            </nav>

            <div className="overflow-hidden rounded-2xl border border-primary/15 bg-card shadow-sm">
              <div className="divide-y divide-primary/10">{children}</div>
              <p className="border-t border-primary/10 px-5 py-4 text-sm text-muted-foreground sm:px-7">עודכן: {LEGAL_UPDATED}</p>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

export function LegalSection({ id, title, icon: Icon, highlight, children }: SectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-20 px-5 py-6 sm:px-7 md:scroll-mt-28", highlight && "bg-cream/60")}>
      <h2 id={`${id}-title`} className="brand-serif mb-3 flex items-center gap-2.5 text-xl font-bold text-primary">
        <Icon className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
        {title}
      </h2>
      <div className="max-w-prose space-y-3 leading-relaxed [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 [&_li]:ps-1 [&_li]:marker:text-gold [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:ps-5">
        {children}
      </div>
    </section>
  );
}

export function SellerTable({ details }: { details: SellerDetail[] }) {
  return (
    <dl className="divide-y divide-primary/10">
      {details.map((d) => (
        <div key={d.label} className="flex min-h-11 items-center gap-4 py-1.5">
          <dt className="w-20 shrink-0 text-sm text-muted-foreground">{d.label}</dt>
          <dd className="min-w-0 break-words font-medium">
            {d.href ? (
              <a href={d.href} className="inline-flex min-h-11 items-center">
                <bdi dir={d.ltr ? "ltr" : undefined}>{d.value}</bdi>
              </a>
            ) : (
              <bdi dir={d.ltr ? "ltr" : undefined}>{d.value}</bdi>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
