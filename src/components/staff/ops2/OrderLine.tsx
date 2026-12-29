"use client";

// One order as one compact row (owner, 2026-12-28: as little space as possible,
// tap to open the details in place). "אשר" stays one tap away, on the row itself.

import * as React from "react";
import { Btn, ils } from "@/components/staff/ui/kit";

export function OrderLine({
  name,
  sub,
  amount,
  state,
  onApprove,
  busy,
  disabled,
  open,
  onToggle,
  children,
}: {
  name: string;
  /** One line under the name, cut when long (the whole text is in the details). */
  sub: string;
  amount: number;
  /** Under the amount: a small pill or word. */
  state?: React.ReactNode;
  /** Only for an order that waits, and only for people who approve. */
  onApprove?: () => void;
  busy?: boolean;
  disabled?: boolean;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 border-b border-line last:border-b-0">
      <div className="flex items-center gap-2.5">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-14 min-w-0 flex-1 items-center justify-between gap-2 py-1 text-start">
          <span className="min-w-0">
            <span className="block truncate font-medium">{name || "בלי שם"}</span>
            <span className="block truncate text-sm text-muted-foreground">{sub}</span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-0.5 text-sm">
            <b className="font-medium tabular-nums">{ils(amount)}</b>
            {state}
          </span>
        </button>
        {onApprove && (
          <Btn small className="min-w-14 shrink-0" disabled={disabled || busy} aria-label={`אשר את ההזמנה של ${name}`} onClick={onApprove}>
            {busy ? "רגע…" : "אשר"}
          </Btn>
        )}
      </div>
      {open && <div className="flex flex-col gap-1 pb-2 text-sm">{children}</div>}
    </div>
  );
}
