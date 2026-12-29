"use client";

// A field that saves by itself (owner, 2026-12-28: no save buttons). What was
// typed stays on the screen until the server has it: a failed save says so and
// offers another try, and a background refresh never puts the old number back.

import * as React from "react";
import { createSaveQueue, type SaveQueue, type SaveStatus } from "@/lib/staff/owner/save-queue";
import { cn } from "@/lib/utils";

type UndoShow = { show: (text: string, run: () => Promise<unknown>) => void };

export type Autosave<T> = {
  /** What to show: the typed value, else the server's. */
  value: T;
  /** `now`: a tap, sent at once. Typing waits for a short pause. */
  set: (v: T, now?: boolean) => void;
  /** Leaving the field: send without waiting. */
  leave: () => void;
  status: SaveStatus;
  error: string | null;
  retry: () => void;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function useAutosave<T>({
  value: server,
  save,
  onSaved,
  undo,
  undoText,
  delay = 700,
}: {
  /** The value as the server last gave it. */
  value: T;
  save: (v: T) => Promise<unknown>;
  /** After it is all saved (reload quietly). */
  onSaved?: () => void;
  /** Offers "ביטול" after a save. */
  undo?: UndoShow;
  undoText?: (v: T) => string;
  delay?: number;
}): Autosave<T> {
  const [draft, setDraft] = React.useState<{ v: T } | null>(null);
  const [status, setStatus] = React.useState<SaveStatus>("idle");
  const [error, setError] = React.useState<string | null>(null);
  // The newest of everything, for the queue that lives as long as the field.
  const now = React.useRef({ server, draft, save, onSaved, undo, undoText });
  now.current = { ...now.current, server, save, onSaved, undo, undoText };
  /** What the server has as far as we know, and what was there before this round of changes. */
  const known = React.useRef<{ v: T }>({ v: server });
  const before = React.useRef<{ v: T } | null>(null);
  const undoing = React.useRef(false);
  const queue = React.useRef<SaveQueue | null>(null);

  const put = React.useCallback((v: T, at: boolean) => {
    now.current.draft = { v };
    setDraft({ v });
    queue.current?.change(at);
  }, []);

  queue.current ??= createSaveQueue<T, unknown>({
    delay,
    // After a failure the server may have it anyway (only the answer was lost), so going back to the old value is sent too.
    read: (must, afterFailure) => {
      const d = now.current.draft;
      return d && (must || afterFailure || !same(d.v, known.current.v)) ? d.v : null;
    },
    send: (v) => now.current.save(v),
    onSaved: (_r, sent) => {
      known.current = { v: sent };
    },
    onStatus: (s, e) => {
      setStatus(s);
      setError(e);
    },
    onSettled: () => {
      const from = before.current;
      const to = now.current.draft;
      before.current = null;
      now.current.onSaved?.();
      if (undoing.current) {
        undoing.current = false;
        return;
      }
      if (from && to && !same(from.v, to.v)) {
        now.current.undo?.show(now.current.undoText?.(to.v) ?? "נשמר ✓", async () => {
          undoing.current = true;
          put(from.v, true);
          await queue.current?.finish();
          undoing.current = false;
        });
      }
    },
  });

  // Something new from the server: it wins, unless there is a change of ours that isn't there yet.
  const key = JSON.stringify(server);
  React.useEffect(() => {
    if (status === "waiting" || status === "saving" || status === "error") return;
    known.current = { v: now.current.server };
    now.current.draft = null;
    setDraft(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // "נשמר ✓" is a word, not a sign: it goes away by itself.
  React.useEffect(() => {
    if (status !== "saved") return;
    const t = window.setTimeout(() => setStatus((s) => (s === "saved" ? "idle" : s)), 2500);
    return () => window.clearTimeout(t);
  }, [status]);

  // Leaving the page, or the phone going to the pocket: what waits goes out now.
  React.useEffect(() => {
    const q = queue.current;
    const hidden = () => document.visibilityState === "hidden" && q?.flushTyped();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      q?.flushTyped();
    };
  }, []);

  const set = React.useCallback(
    (v: T, at = false) => {
      before.current ??= { v: now.current.draft ? now.current.draft.v : now.current.server };
      put(v, at);
    },
    [put],
  );
  return {
    value: draft ? draft.v : server,
    set,
    leave: () => queue.current?.flushTyped(),
    status,
    error,
    retry: () => queue.current?.flush(),
  };
}

/** Under or beside the field: "שומר…", "נשמר ✓", or what went wrong with another try. */
export function SaveNote({ field, className }: { field: Pick<Autosave<unknown>, "status" | "error" | "retry">; className?: string }) {
  if (field.status === "error") {
    return (
      <span role="alert" className={cn("flex flex-wrap items-center gap-x-2 text-sm text-attention-ink", className)}>
        {field.error || "לא נשמר"}
        <button type="button" onClick={field.retry} className="min-h-11 font-medium underline underline-offset-2">
          לנסות שוב
        </button>
      </span>
    );
  }
  if (field.status === "saving" || field.status === "saved") {
    return (
      <span role="status" className={cn("text-sm", field.status === "saved" ? "text-success" : "text-muted-foreground", className)}>
        {field.status === "saved" ? "נשמר ✓" : "שומר…"}
      </span>
    );
  }
  return null;
}

/** A value that is only kept here (sent later with one tap), for the same inputs. */
export function plainField<T>(value: T, set: (v: T) => void): Autosave<T> {
  return { value, set, leave: () => {}, status: "idle", error: null, retry: () => {} };
}

/** "₪" and a number to type; empty = not written. */
export function MoneyField({
  label,
  field,
  placeholder,
  className,
}: {
  label: string;
  field: Autosave<number | null>;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = React.useState<string | null>(null);
  return (
    <span className={cn("inline-flex h-11 items-center gap-1 rounded-lg border border-input bg-white px-2.5 focus-within:border-primary", className)} dir="ltr">
      <span aria-hidden="true" className="text-muted-foreground">
        ₪
      </span>
      <input
        inputMode="decimal"
        aria-label={label}
        placeholder={placeholder}
        value={text ?? (field.value === null ? "" : String(field.value))}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const clean = e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
          setText(clean);
          const n = Number(clean);
          field.set(clean === "" || !Number.isFinite(n) ? null : n);
        }}
        onBlur={() => {
          setText(null);
          field.leave();
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="h-full w-20 min-w-0 bg-transparent text-lg font-medium tabular-nums outline-none"
      />
    </span>
  );
}
