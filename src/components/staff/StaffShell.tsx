"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, BookOpen, Phone, RefreshCw, UserRound } from "lucide-react";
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
  /** The worker's first name, shown in the toolbar. */
  firstName: string;
};

const ShellContext = createContext<ShellInfo | null>(null);

/**
 * The staff app frame (docs/screens-plan.html): the page itself, and at the
 * bottom the tabs of this person's role. A single-screen role has no tabs.
 * The top row (title, person icon, call button) is drawn by StaffPageHeader.
 */
export function StaffShell({
  employee,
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
    <ShellContext.Provider value={{ tabs, home, calls, firstName: employee.full_name.trim().split(/\s+/)[0] ?? "" }}>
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
                    // The tabs load ahead with their data on entering the site (owner, 2026-12-10).
                    prefetch
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex min-h-14 flex-1 items-center justify-center border-t-2 px-1 text-[15px] transition lg:flex-none lg:border-b-2 lg:border-t-0 lg:px-4",
                      on ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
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

/**
 * "צריך עזרה?" (owner, 2026-12-20): one button instead of the guide, help and
 * call icons. It opens the guide and the numbers: the owners and the ops
 * managers first, then the people this Friday needs. A tap outside closes it.
 */
function HelpButton({ calls }: { calls: CallTarget[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          "inline-flex h-11 shrink-0 items-center rounded-full border bg-card px-3.5 text-sm text-foreground hover:bg-accent",
          open && "border-foreground",
        )}
      >
        {/* Short on a phone, so the page title has room. */}
        <span className="sm:hidden">עזרה?</span>
        <span className="hidden sm:inline">צריך עזרה?</span>
      </button>
      {open && (
        <div className="absolute end-0 top-12 z-40 min-w-60 rounded-xl border bg-card p-1 shadow-lg">
          <Link href="/staff/guide" className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 text-[15px] hover:bg-accent">
            <span>מדריך</span>
            <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
          {calls.length > 0 && <div className="mx-3 my-1 border-t" />}
          {calls.map((c) => (
            <a
              key={c.id}
              href={telHref(c.phone)}
              className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 text-[15px] hover:bg-accent"
            >
              <span className="truncate">{c.name}</span>
              <Phone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** The folder of this Friday from the call list (seller's close, owner 2026-12-19), or null. */
export function useFolderCall(): CallTarget | null {
  const info = useContext(ShellContext);
  return info?.calls.find((c) => /מקפל$/.test(c.name)) ?? null;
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
          <h1 className="line-clamp-2 text-xl font-medium leading-tight lg:text-2xl">{title}</h1>
          {sub && <div className="line-clamp-2 text-sm leading-snug text-muted-foreground">{sub}</div>}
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
        {info && (
          // The toolbar: the worker's name, my area, and calling.
          <div className="flex shrink-0 items-center gap-2">
            {info.firstName && <span className="hidden text-sm text-muted-foreground sm:inline">{info.firstName}</span>}
            <PersonButton />
            <HelpButton calls={info.calls} />
          </div>
        )}
      </div>
      {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
