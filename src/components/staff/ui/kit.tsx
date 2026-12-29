"use client";

// The building blocks of the staff screens, copied from the demo boards
// (docs/screens-plan.html, https://claude.ai/artifact/YVR94T2DtVrKQRus4YVcjF):
// white cards with a sand border, full-width ink buttons, small status pills,
// "− N +" steppers, a segmented toggle on a sand track, bottom sheets.
// Sizes are the boards' (a 300px phone) scaled to a real 375px phone.

import { useEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** White card, sand border, radius 12. Colors and their roles: .staff-theme in globals.css. */
export function Box({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-xl border border-border bg-card px-3.5 py-3 text-[15px]", className)} {...rest}>
      {children}
    </div>
  );
}

/** A line inside a card: label on the right, value on the left, thin divider. */
export function Line({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex min-h-11 items-center justify-between gap-2 border-b border-line py-2 last:border-b-0", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Small grey text. */
export function Muted({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("text-sm text-muted-foreground", className)}>{children}</div>;
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "ink" | "outline" | "danger"; small?: boolean };

/**
 * Full-width dark button (radius 10); "outline" = white with an ink border.
 * On a computer (lg) it takes its own width instead of a full bar.
 */
export function Btn({ tone = "ink", small, className, children, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-[10px] font-medium transition disabled:opacity-50",
        small ? "min-h-11 px-3 text-sm" : "min-h-12 w-full px-3 text-base lg:w-auto lg:min-w-40 lg:px-6",
        tone === "ink" && "bg-primary text-white hover:bg-primary/90",
        tone === "outline" && "border border-primary bg-white text-foreground hover:bg-accent",
        tone === "danger" && "bg-attention-ink text-white hover:bg-attention-ink/90",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export type PillTone = "ok" | "grey" | "wait" | "warn" | "ink";

/** Small rounded status chip: ok = done, wait = waiting, warn = needs someone now, grey = neutral, ink = chosen. */
export function Pill({ tone = "grey", className, children }: { tone?: PillTone; className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px]",
        tone === "ok" && "bg-success-soft text-success",
        tone === "grey" && "bg-secondary text-foreground/80",
        tone === "wait" && "bg-warning-soft text-warning-ink",
        tone === "warn" && "bg-attention-soft text-attention-ink",
        tone === "ink" && "bg-primary text-white",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Something that needs attention, as text. */
export function Warn({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("text-sm text-attention-ink", className)}>{children}</div>;
}

/**
 * A number the user can type: while typing, the field may be empty or
 * partial ("1" on the way to "12"); it is committed as it goes and settled on
 * blur, so clearing the field never snaps back to the minimum mid-typing.
 */
export function useTypedNumber(value: number, commit: (n: number) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  return {
    value: draft ?? String(value),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value.replace(/[^\d]/g, "");
      setDraft(v);
      if (v !== "") commit(Number(v));
    },
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.target.select(),
    onBlur: () => {
      if (draft !== null && draft !== "") commit(Number(draft));
      else if (draft === "") commit(value);
      setDraft(null);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    },
  };
}

/** Compact "− N +"; the number is a field you can type in. */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = 9999,
  label,
  warn,
  big,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  label: string;
  /** Number in the attention color (differs from what was expected). */
  warn?: boolean;
  big?: boolean;
}) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, Math.trunc(n) || 0)));
  const typed = useTypedNumber(value, set);
  const btn = "inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-xl leading-none hover:bg-accent disabled:opacity-30";
  return (
    <div className="flex shrink-0 items-center" role="group" aria-label={label} dir="ltr">
      <button type="button" className={btn} onClick={() => set(value - 1)} disabled={value <= min} aria-label="פחות">
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        {...typed}
        aria-label={label}
        className={cn(
          "h-10 w-14 rounded-lg border border-input bg-white text-center font-medium tabular-nums outline-none focus:border-primary [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
          big ? "text-2xl" : "text-lg",
          warn && "text-attention-ink",
        )}
      />
      <button type="button" className={btn} onClick={() => set(value + 1)} disabled={value >= max} aria-label="עוד">
        +
      </button>
    </div>
  );
}

/** Segmented toggle on a sand track. */
export function Segmented<K extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: K;
  onChange: (k: K) => void;
  options: { key: K; label: React.ReactNode }[];
  label: string;
}) {
  return (
    <div className="flex rounded-[10px] bg-secondary p-[3px]" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="tab"
          aria-selected={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "min-h-11 flex-1 rounded-lg px-2 text-[15px] transition",
            value === o.key ? "bg-white font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Tabs right under the page title (the seller's מכירה / הזמנות). */
export function TopTabs<K extends string>({
  value,
  onChange,
  options,
}: {
  value: K;
  onChange: (k: K) => void;
  options: { key: K; label: React.ReactNode }[];
}) {
  return (
    <div className="-mx-4 mb-3 flex border-b border-border bg-card lg:mx-0 lg:rounded-t-xl" role="tablist">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="tab"
          aria-selected={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "min-h-12 flex-1 border-b-2 text-[15px]",
            value === o.key ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Dark summary card (the ops budget, the owner's numbers). */
export function InkBox({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("rounded-xl bg-primary p-3.5 text-[15px] text-white", className)}>{children}</div>;
}

/** Thin progress bar (gold on dark, ink on light). */
export function Bar({ value, onDark }: { value: number; onDark?: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <div className={cn("h-1.5 rounded", onDark ? "bg-white/20" : "bg-secondary")}>
      <div className={cn("h-1.5 rounded", onDark ? "bg-gold" : "bg-primary")} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** "חייג לשירה": a small underlined call link. */
export function CallLink({ phone, children, chip }: { phone: string | null | undefined; children: React.ReactNode; chip?: boolean }) {
  if (!phone) return null;
  return (
    <a
      href={`tel:${phone.replace(/[^\d+]/g, "")}`}
      className={cn(
        "inline-flex min-h-11 shrink-0 items-center text-sm",
        chip ? "self-center" : "underline underline-offset-2",
      )}
    >
      {chip ? <span className="rounded-full bg-white px-2.5 py-0.5 text-foreground">{children}</span> : children}
    </a>
  );
}

/** A pill you tap (a choice): the pill looks as in the demo, the tap area is 44px tall. */
export function Chip({
  on,
  onClick,
  tone,
  children,
  className,
}: {
  on: boolean;
  onClick: () => void;
  /** Overrides the on / off colors (e.g. a warning). */
  tone?: PillTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn("inline-flex min-h-11 items-center", className)}>
      <Pill tone={tone ?? (on ? "ink" : "grey")} className="min-h-9 px-3.5 text-sm">
        {children}
      </Pill>
    </button>
  );
}

/**
 * A dialog that slides up from the bottom (the demo's sale window and filter).
 * Closes with ✕, a tap outside, Escape, or a swipe down on its top. On a
 * computer (lg) it opens as a centered dialog.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  centered = false,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  /** A dialog in the middle of the screen on a phone too (charts, tables), not a sheet from the bottom. */
  centered?: boolean;
}) {
  const start = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);
  useEffect(() => {
    if (!open) return;
    setDrag(0);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      html.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => {
      start.current = e.touches[0].clientY;
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (start.current !== null) setDrag(Math.max(0, e.touches[0].clientY - start.current));
    },
    onTouchEnd: () => {
      start.current = null;
      if (drag > 80) onClose();
      else setDrag(0);
    },
  };
  return (
    <div
      className={cn("fixed inset-0 z-50 flex flex-col", centered ? "items-center justify-center p-4" : "justify-end lg:items-center lg:justify-center lg:p-6")}
      role="dialog"
      aria-modal="true"
    >
      <button type="button" aria-label="סגירה" className="absolute inset-0 bg-primary/35" onClick={onClose} />
      <div
        className={cn(
          "relative mx-auto max-h-[90vh] w-full max-w-lg overflow-y-auto bg-background px-4 transition-transform",
          centered ? "rounded-[18px] pb-5 pt-4" : "rounded-t-[18px] pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2 lg:rounded-[18px] lg:pb-5 lg:pt-4",
        )}
        style={drag && !centered ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
      >
        <div {...(centered ? {} : swipe)} className={centered ? undefined : "touch-none lg:touch-auto"}>
          {!centered && <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-sand lg:hidden" aria-hidden="true" />}
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-lg font-medium">{title}</p>
            <button type="button" onClick={onClose} aria-label="סגירה" className="-me-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="flex flex-col gap-3">{children}</div>
      </div>
    </div>
  );
}

/** A small section label above a card. */
export function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("text-sm text-muted-foreground", className)}>{children}</div>;
}

/** Spinner-free loading / error lines in the demo's quiet style. */
export function Quiet({ children }: { children: React.ReactNode }) {
  return <Box className="py-8 text-center text-muted-foreground">{children}</Box>;
}

/** "₪1,240" as in the demo. */
export function ils(n: number | null | undefined): string {
  const v = Number(n) || 0;
  return `₪${v.toLocaleString("he-IL", { maximumFractionDigits: 2 })}`;
}

/**
 * A block that is one line until tapped (title + a short summary), and folds
 * back on a second tap. The staff screens keep big things folded (owner, 2026-12-09).
 */
export function Fold({
  title,
  summary,
  defaultOpen = false,
  className,
  children,
}: {
  title: React.ReactNode;
  /** The short line shown next to the title, open or closed. */
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={cn("rounded-xl border border-border bg-card text-[15px]", className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-12 w-full items-center justify-between gap-2 px-3.5 py-2 text-start"
      >
        <b className="min-w-0 truncate font-medium">{title}</b>
        <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
          {summary}
          <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open && <div className="border-t border-line px-3.5 pb-3 pt-2.5">{children}</div>}
    </div>
  );
}
