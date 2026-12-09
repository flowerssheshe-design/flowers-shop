"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, RefreshCw, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StaffRole } from "@/lib/staff/access";
import { activeTab, isTabRoot, telHref, type CallTarget, type StaffTab } from "@/lib/staff/shell";
import { T } from "@/lib/staff/labels";
import { requestStaffRefresh } from "@/lib/staff/refresh";

export type ShellEmployee = {
  id: string;
  full_name: string;
  role: StaffRole;
  roles?: string[];
  work_types: string[];
};

type ShellInfo = {
  tabs: StaffTab[];
  home: string;
  calls: CallTarget[];
};

const ShellContext = createContext<ShellInfo | null>(null);

/**
 * The staff app frame (docs/screens-plan.html): the page itself, and at the
 * bottom the tabs of this person's role. A single-screen role has no tabs.
 * The top row (title, person icon, call button) is drawn by StaffPageHeader.
 */
export function StaffShell({
  tabs,
  home,
  calls,
  children,
}: {
  employee: ShellEmployee;
  tabs: StaffTab[];
  home: string;
  calls: CallTarget[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const active = activeTab(tabs, pathname);
  const showTabs = tabs.length > 1;

  return (
    <ShellContext.Provider value={{ tabs, home, calls }}>
      {/* Phone: tabs at the bottom (as in the demo). Computer (lg): a top bar, content centered. */}
      <div className="flex min-h-screen flex-col bg-background">
        <main className={cn("mx-auto w-full min-w-0 max-w-6xl px-4 pt-3 lg:max-w-5xl lg:px-8 lg:pb-12 lg:pt-6", showTabs ? "pb-24" : "pb-8")}>{children}</main>
        {showTabs && (
          <nav
            aria-label="לשוניות"
            className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:sticky lg:top-0 lg:order-first lg:border-b lg:border-t-0 lg:pb-0"
          >
            <div className="mx-auto flex max-w-6xl lg:max-w-5xl lg:gap-1 lg:px-8">
              {tabs.map((t) => {
                const on = t === active;
                return (
                  <Link
                    key={t.key}
                    href={t.href}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex min-h-14 flex-1 items-center justify-center px-1 text-[15px] transition lg:flex-none lg:border-b-2 lg:px-4",
                      on ? "font-medium text-foreground lg:border-[#1E2934]" : "text-muted-foreground hover:text-foreground lg:border-transparent",
                    )}
                  >
                    {t.label}
                  </Link>
                );
              })}
            </div>
          </nav>
        )}
      </div>
    </ShellContext.Provider>
  );
}

/** "Person in charge: name · חייג", one per person (the ops manager has two). */
function CallStrip({ calls }: { calls: CallTarget[] }) {
  if (calls.length === 0) return null;
  return (
    <div className="flex gap-2">
      {calls.map((c) => (
        <a
          key={c.id}
          href={telHref(c.phone)}
          className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-[10px] bg-secondary px-3.5 text-[15px] text-secondary-foreground hover:bg-secondary/80"
        >
          <span className="truncate">{c.name}</span>
          <span className="shrink-0 font-medium">חייג</span>
        </a>
      ))}
    </div>
  );
}

/** Round person button: opens "my area" (instead of a "אני" tab). */
function PersonButton() {
  const pathname = usePathname();
  const on = pathname === "/staff/me";
  return (
    <Link
      href="/staff/me"
      aria-label="האזור האישי"
      aria-current={on ? "page" : undefined}
      className={cn(
        "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition",
        on ? "border-foreground bg-foreground text-background" : "bg-card text-foreground hover:bg-accent",
      )}
    >
      <UserRound className="h-5 w-5" aria-hidden="true" />
    </Link>
  );
}

/** Back to the tab this page belongs to (or home), for pages opened from inside a tab. */
function BackButton({ info }: { info: ShellInfo }) {
  const router = useRouter();
  const pathname = usePathname();
  if (isTabRoot(info.tabs, pathname, info.home)) return null;
  const to = activeTab(info.tabs, pathname)?.href ?? info.home;
  return (
    <button
      type="button"
      aria-label="חזרה"
      onClick={() => (window.history.length > 1 ? router.back() : router.push(to))}
      className="-ms-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
    >
      <ArrowRight className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

/**
 * The top of every staff page: title, person icon (my area) and, under it,
 * the call button to the person in charge. No explanation lines under the
 * title (owner's decision, 2026-12-08), so `description` is not shown.
 */
export function StaffPageHeader({
  title,
  sub,
  onBack,
  actions,
  refresh = true,
}: {
  title: string;
  /** A short fact under the title, as in the demo ("דוכן מרכז", "לשישי 12.12"). Not an explanation. */
  sub?: React.ReactNode;
  /** A back arrow for a view inside the page (history, closing…). */
  onBack?: () => void;
  /** Kept for the callers; not shown. */
  description?: string;
  actions?: React.ReactNode;
  /** A refresh button that reloads all the data on the page (off for pages with their own). */
  refresh?: boolean;
}) {
  const info = useContext(ShellContext);
  const [spinning, setSpinning] = useState(false);
  function onRefresh() {
    requestStaffRefresh();
    setSpinning(true);
    window.setTimeout(() => setSpinning(false), 800);
  }
  return (
    <div className="mb-4">
      <div className="flex min-h-14 items-center gap-2">
        {onBack ? (
          <button
            type="button"
            aria-label="חזרה"
            onClick={onBack}
            className="-ms-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
          >
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : (
          info && <BackButton info={info} />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-medium lg:text-2xl">{title}</h1>
          {sub && <div className="truncate text-sm text-muted-foreground">{sub}</div>}
        </div>
        {refresh && (
          <button
            type="button"
            onClick={onRefresh}
            aria-label={T.refresh}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <RefreshCw className={cn("h-4 w-4", spinning && "animate-spin")} aria-hidden="true" />
          </button>
        )}
        {info && <PersonButton />}
      </div>
      {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
      {info && info.calls.length > 0 && (
        <div className="mt-2">
          <CallStrip calls={info.calls} />
        </div>
      )}
    </div>
  );
}
