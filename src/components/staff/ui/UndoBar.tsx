"use client";

// "אושר ✓ · ביטול": for a few seconds after a one-tap action (owner, 2026-12-28:
// no save buttons, one tap does it, and a mistake is one tap back).

import * as React from "react";

type Item = { text: string; run: () => Promise<unknown> };

/** `show(text, run)`: run handles its own errors. */
export function useUndo(ms = 7000) {
  const [item, setItem] = React.useState<Item | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!item || busy) return;
    const t = window.setTimeout(() => setItem(null), ms);
    return () => window.clearTimeout(t);
  }, [item, busy, ms]);
  const show = React.useCallback((text: string, run: Item["run"]) => setItem({ text, run }), []);
  async function undo() {
    if (!item || busy) return;
    setBusy(true);
    try {
      await item.run();
    } finally {
      setBusy(false);
      setItem((cur) => (cur === item ? null : cur));
    }
  }
  return { item, busy, show, undo };
}

/** Above the bottom tabs, on any screen. */
export function UndoBar({ state }: { state: ReturnType<typeof useUndo> }) {
  if (!state.item) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-primary ps-4 text-[15px] text-white lg:bottom-6"
    >
      <span className="min-w-0 truncate">{state.item.text}</span>
      <button
        type="button"
        disabled={state.busy}
        onClick={() => void state.undo()}
        className="min-h-12 shrink-0 px-4 font-medium underline underline-offset-2 disabled:opacity-60"
      >
        {state.busy ? "מבטל…" : "ביטול"}
      </button>
    </div>
  );
}
