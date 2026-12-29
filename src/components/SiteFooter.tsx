"use client";

import Image from "next/image";
import Link from "next/link";
import { Clock, Mail, MapPin, Phone, Store } from "lucide-react";
import { useSystemSettings } from "@/lib/useSystemSettings";
import {
  ACCESSIBILITY_PATH,
  CANCEL_PATH,
  PRIVACY_PATH,
  SHOP_NAME,
  TERMS_PATH,
  formatAddress,
  mentions,
  sellerDetails,
} from "@/lib/shop";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: TERMS_PATH, label: "תנאי הזמנה" },
  { href: PRIVACY_PATH, label: "פרטיות והודעות" },
  { href: ACCESSIBILITY_PATH, label: "נגישות" },
];

const link = "underline-offset-4 hover:text-primary hover:underline";
const heading = "text-base font-bold text-primary";
const icon = "h-4 w-4 shrink-0 text-primary/70";
const row = "flex min-h-11 items-center gap-2.5 md:min-h-9";

/**
 * Bottom of every customer page and the site's "צור קשר" (/#contact): how to
 * reach us, where to pick up, cancelling an order, who the seller is and the
 * legal pages. Each detail appears once.
 */
export function SiteFooter({
  className,
  pickupPoints = [],
}: {
  className?: string;
  /** The stalls customers can pick up from, where the page knows them; else the shop's pickup address. */
  pickupPoints?: { id: string; name: string; location: string | null }[];
}) {
  const settings = useSystemSettings();
  const details = sellerDetails(settings);
  const find = (label: string) => details.find((d) => d.label === label);
  const phone = find("טלפון");
  const email = find("אימייל");
  const address = find("כתובת")?.value ?? "";

  const places = pickupPoints.map((p) => ({
    id: p.id,
    text: [p.name, formatAddress(p.location)].filter(Boolean).join(" – "),
  }));
  if (places.length === 0 && address) places.push({ id: "address", text: address });
  const addressShown = places.some((p) => mentions(p.text, address));

  // The seller line: who sells, and the address only when it isn't already above.
  const seller = [
    find("בעל העסק")?.value,
    find("מספר עוסק") && `מספר עוסק ${find("מספר עוסק")?.value}`,
    addressShown ? null : address,
  ].filter(Boolean);

  return (
    <footer id="contact" className={cn("scroll-mt-20 border-t border-gold/40 bg-cream/50 text-sm text-foreground/80", className)}>
      <div className="container max-w-5xl pb-5 pt-8">
        <div className="grid gap-6 md:grid-cols-[1.2fr_1fr_1.2fr] md:gap-10">
          <div>
            <div className="flex items-center gap-3">
              <Image src="/lev-mark.svg" alt="" aria-hidden="true" width={44} height={44} unoptimized className="h-11 w-11 shrink-0" />
              <p className="leading-tight" aria-label={SHOP_NAME}>
                <span className="brand-serif block text-xl font-bold text-primary">לתת מהלב</span>
                <span>פרחים בכל שישי</span>
              </p>
            </div>
            <Link
              href={CANCEL_PATH}
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-primary/40 bg-card px-6 font-semibold text-primary transition hover:bg-accent"
            >
              ביטול הזמנה
            </Link>
          </div>

          <section aria-labelledby="footer-contact">
            <h2 id="footer-contact" className={heading}>
              דברו איתנו
            </h2>
            <ul className="mt-1.5">
              {phone && (
                <li>
                  <a href={phone.href} className={cn(row, link)}>
                    <Phone className={icon} aria-hidden="true" />
                    <span className="sr-only">טלפון</span>
                    <bdi dir="ltr" className="tabular-nums">{phone.value}</bdi>
                  </a>
                </li>
              )}
              {email && (
                <li>
                  <a href={email.href} className={cn(row, link)}>
                    <Mail className={icon} aria-hidden="true" />
                    <span className="sr-only">אימייל</span>
                    <bdi dir="ltr" className="break-all">{email.value}</bdi>
                  </a>
                </li>
              )}
              {settings.business_hours && (
                <li className={row}>
                  <Clock className={icon} aria-hidden="true" />
                  <span className="sr-only">שעות פעילות</span>
                  {settings.business_hours}
                </li>
              )}
            </ul>
          </section>

          <section aria-labelledby="footer-pickup">
            <h2 id="footer-pickup" className={heading}>
              איסוף עצמי ביום שישי
            </h2>
            <ul className="mt-1.5">
              {places.map((p) => (
                <li key={p.id} className={row}>
                  <MapPin className={icon} aria-hidden="true" />
                  {p.text}
                </li>
              ))}
              {settings.pickup_hours && (
                <li className={row}>
                  <Store className={icon} aria-hidden="true" />
                  <span>
                    שעות איסוף <bdi className="tabular-nums">{settings.pickup_hours}</bdi>
                  </span>
                </li>
              )}
            </ul>
          </section>
        </div>

        <div className="mt-6 flex flex-col gap-2 border-t border-primary/15 pt-3 md:flex-row md:items-center md:justify-between">
          <nav aria-label="מידע ותנאים">
            <ul className="-mx-2 flex flex-wrap">
              {LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={cn("inline-flex min-h-11 items-center px-2", link)}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {seller.length > 0 && <p className="text-xs leading-relaxed">{seller.join(" · ")}</p>}
        </div>
      </div>
    </footer>
  );
}
