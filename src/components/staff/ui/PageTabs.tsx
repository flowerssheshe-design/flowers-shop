import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Two or three pages shown as one, switched by a quiet segmented control at the top
 * (owner, 2026-12-10: "דוכנים" = ניהול + סטטיסטיקה, "כסף" = כסף + שכר).
 */
export function PageTabs({ tabs, active, extra }: { tabs: { href: string; label: string }[]; active: string; extra?: React.ReactNode }) {
  return (
    <nav className="mb-3 flex w-fit items-center gap-1 rounded-full bg-black/5 p-1 text-sm" aria-label="חלקי הדף">
      {tabs.map((t) => {
        const on = t.href === active;
        return (
          <React.Fragment key={t.href}>
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex min-h-9 items-center rounded-full px-4 transition",
              on ? "bg-white font-medium shadow-sm" : "text-muted-foreground active:opacity-70",
            )}
          >
            {t.label}
          </Link>
          {/* The active page's own parts open right next to it (owner, 2026-12-10: שכר's icons). */}
          {on && extra && <span className="flex items-center gap-0.5 duration-200 animate-in fade-in slide-in-from-right-2">{extra}</span>}
          </React.Fragment>
        );
      })}
    </nav>
  );
}

export const STALL_TABS = [
  { href: "/staff/summary/stalls", label: "סטטיסטיקה" },
  { href: "/staff/stalls", label: "ניהול" },
];

export const BOUQUET_TABS = [
  { href: "/staff/summary/bouquets", label: "סטטיסטיקה" },
  { href: "/staff/products", label: "ניהול" },
];

export const MONEY_TABS = [
  { href: "/staff/money", label: "כסף" },
  { href: "/staff/payroll", label: "שכר" },
];
