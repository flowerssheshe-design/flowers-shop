"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One compact line inside a white block (owner, 2026-12-28: little space, tap
 * to open in place): the name, the key fact at the end, a chevron. The page
 * keeps which one is open, so only one is. `actions` = small icons beside it.
 */
export function OpenRow({
  title,
  sub,
  end,
  actions,
  open,
  onToggle,
  children,
  className,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  /** The key fact. */
  end?: React.ReactNode;
  actions?: React.ReactNode;
  open: boolean;
  /** Missing: a plain line, nothing to open. */
  onToggle?: () => void;
  children?: React.ReactNode;
  className?: string;
}) {
  const main = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        {sub && <span className="block truncate text-sm text-muted-foreground">{sub}</span>}
      </span>
      {end && <span className="flex shrink-0 items-center gap-2 text-sm tabular-nums">{end}</span>}
      {onToggle && <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />}
    </>
  );
  const line = "flex min-h-[52px] min-w-0 flex-1 items-center gap-2 py-1.5 text-start";
  return (
    <div className={cn("border-b border-line last:border-b-0", className)}>
      <div className="flex items-center gap-1">
        {onToggle ? (
          <button type="button" onClick={onToggle} aria-expanded={open} className={line}>
            {main}
          </button>
        ) : (
          <div className={line}>{main}</div>
        )}
        {actions && <span className="flex shrink-0 items-center">{actions}</span>}
      </div>
      {open && children && <div className="pb-3">{children}</div>}
    </div>
  );
}

/** The "done" button: says what a tap means (owner, 2026-12-29: an empty circle was not clear); green ✓ = done, a second tap takes it back. */
export function CheckMark({ on, word, label, disabled, onClick }: { on: boolean; word: string; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "h-11 min-w-[4.5rem] shrink-0 rounded-xl border px-3 text-[15px] font-medium transition disabled:opacity-40",
        on ? "border-success bg-success text-white" : "border-primary bg-white",
      )}
    >
      {on ? "✓" : word}
    </button>
  );
}

/** A small heading above a white block, with a short fact at its end. */
export function Heading({ children, end }: { children: React.ReactNode; end?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 px-1 pb-1.5 pt-4">
      <h2 className="font-medium">{children}</h2>
      {end && <span className="shrink-0 text-sm text-muted-foreground">{end}</span>}
    </div>
  );
}

type Texts = { greeting_note?: string | null; notes?: string | null };
/** One short line of an order's note and greeting, for the closed row; null when there are none. */
export function notesLine(o: Texts): string | null {
  return [o.notes && `הערה: ${o.notes}`, o.greeting_note && `ברכה: ${o.greeting_note}`].filter(Boolean).join(" · ") || null;
}
/** The note and the whole greeting, as the customer wrote them. */
export function OrderNotes({ notes, greeting_note }: Texts) {
  if (!notes && !greeting_note) return null;
  return (
    <div className="flex flex-col gap-1.5 whitespace-pre-line break-words">
      {notes && (
        <p>
          <span className="text-muted-foreground">הערה: </span>
          {notes}
        </p>
      )}
      {greeting_note && (
        <p>
          <span className="text-muted-foreground">ברכה: </span>
          {greeting_note}
        </p>
      )}
    </div>
  );
}
