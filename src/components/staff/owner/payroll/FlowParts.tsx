"use client";

// The one look of "כסף" and "שכר" (owner, 2026-12-28: elegant, not full of
// squares): a leading number with no frame, then one white surface of rows
// between hairlines. A row opens in place; its fields are a soft fill.

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";

/** "₪1,240", and "−₪50" with the minus kept on the left inside Hebrew text. */
export const shekels = (n: number) => (n < 0 ? `\u200e−${ils(-n)}` : ils(n));

/** A field inside a row: a soft fill instead of a border. 44px high. */
export const SOFT_FIELD =
  "h-11 min-w-0 rounded-lg border border-transparent bg-line text-center text-base tabular-nums outline-none placeholder:text-muted-foreground focus-visible:outline-ring focus-visible:outline-offset-0 disabled:opacity-60";

/** The number of the page: it leads by its size. */
export function Lead({ label, value, tone, children }: { label: string; value: string; tone?: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={cn("whitespace-nowrap text-[2rem] font-medium leading-10 tabular-nums", tone)}>
        <bdi dir="ltr">{value}</bdi>
      </div>
      {children}
    </div>
  );
}

/** A small heading over a surface, with one short fact at its end. */
export function Head({ children, end }: { children: React.ReactNode; end?: React.ReactNode }) {
  return (
    <div className="flex min-h-6 items-baseline justify-between gap-3 px-1">
      <h2 className="shrink-0 text-[15px] font-medium [font-family:inherit]">{children}</h2>
      <span className="min-w-0 truncate text-sm text-muted-foreground">{end}</span>
    </div>
  );
}

export function Chevron({ open }: { open: boolean }) {
  return <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />;
}

/** The colour square of the legends. */
export function Swatch({ color }: { color: string }) {
  return <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: color }} aria-hidden="true" />;
}

/**
 * One row of a surface: the name with a small line under it, and at the end
 * the number. With `onToggle` it opens its details in place.
 */
export function FoldRow({
  title,
  sub,
  end,
  endSub,
  bar,
  action,
  open = false,
  onToggle,
  rowRef,
  children,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  end?: React.ReactNode;
  endSub?: React.ReactNode;
  /** A thin bar under the row's line. */
  bar?: React.ReactNode;
  /** A button at the end of the row, next to what opens it. */
  action?: React.ReactNode;
  open?: boolean;
  /** Left out: nothing to open. */
  onToggle?: (row: HTMLElement | null) => void;
  rowRef?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
}) {
  const id = React.useId();
  const look = "flex min-h-[54px] w-full min-w-0 flex-1 flex-col justify-center gap-2 py-2 text-start";
  const line = (
    <>
      <span className="flex w-full items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[15px] font-medium leading-5">{title}</span>
          {sub && <span className="flex min-w-0 gap-1 text-[13px] leading-[18px] text-muted-foreground">{sub}</span>}
        </span>
        <span className="shrink-0 text-end text-[15px] leading-5 tabular-nums">
          {end}
          {endSub && <span className="block text-[13px] leading-[18px] text-muted-foreground">{endSub}</span>}
        </span>
        {onToggle && <Chevron open={open} />}
      </span>
      {bar}
    </>
  );
  const head = onToggle ? (
    <button
      type="button"
      onClick={(e) => onToggle(e.currentTarget.closest<HTMLElement>("[data-row]"))}
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      className={look}
    >
      {line}
    </button>
  ) : (
    <div className={look}>{line}</div>
  );
  return (
    <div data-row="" ref={rowRef} className="scroll-mb-32 scroll-mt-16 border-t border-line first:border-t-0 lg:scroll-mb-8 lg:scroll-mt-32">
      {action ? (
        <div className="flex items-center gap-1.5">
          {head}
          {action}
        </div>
      ) : (
        head
      )}
      {open && (
        <div id={id} className="pb-3">
          {children}
        </div>
      )}
    </div>
  );
}

/** One line of an opened row, its number under the row's own number. */
export function PartLine({ color, name, share, amount }: { color?: string; name: React.ReactNode; share?: number; amount: string }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-2 pe-6 text-sm">
      <span className="flex min-w-0 items-center gap-2">
        {color && <Swatch color={color} />}
        <span className="truncate">{name}</span>
      </span>
      <span className="shrink-0 tabular-nums">
        {share !== undefined && <span className="text-muted-foreground">{share}%</span>} {amount}
      </span>
    </div>
  );
}
