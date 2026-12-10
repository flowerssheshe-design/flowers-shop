"use client";

import * as React from "react";

/**
 * Data a staff page sent with its HTML (see lib/staff/preload-server.ts),
 * keyed by the exact API URL. A view takes it once, at its first load: a later
 * mount, a refresh or a save fetches as before.
 */
type Store = { data: Record<string, unknown>; used: Set<string>; fresh: boolean };

// Data younger than this came with a page just loaded; older came from a page the
// browser kept (staleTimes): show it at once, but fetch again in the background.
const FRESH_MS = 20_000;

const Ctx = React.createContext<Store | null>(null);

export function Preload({ data, children }: { data: Record<string, unknown>; children: React.ReactNode }) {
  const [store] = React.useState<Store>(() => {
    const at = data.__at;
    return { data, used: new Set(), fresh: typeof at !== "number" || Date.now() - at < FRESH_MS };
  });
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export type Initial<R> = {
  data: R;
  accepts: (url: string) => boolean;
  take: () => void;
  /** Loaded just now with the page; false for a page the browser kept: still fetch. */
  fresh?: boolean;
};

/** The page's data for this URL, if it came with the page and no view has used it yet. */
export function usePreloaded<R>(key: string | null): Initial<R> | undefined {
  const store = React.useContext(Ctx);
  const [initial] = React.useState<Initial<R> | undefined>(() => {
    if (!store || !key || store.used.has(key) || !(key in store.data)) return undefined;
    return { data: store.data[key] as R, accepts: (u) => u === key, take: () => store.used.add(key), fresh: store.fresh };
  });
  return initial;
}

/**
 * For data hooks, from the load effect: "skip" when the first load for `url`
 * can be skipped because the page already brought it, "mismatch" when the
 * page's data is for another URL (drop it and fetch), else "none". Used once.
 */
export function useSkipFirstLoad<R>(initial: Initial<R> | undefined) {
  const pending = React.useRef(initial);
  // React's StrictMode (dev) runs the first load effect twice in a row: the
  // second run of that same first load must skip too, or every page fetches
  // what it brought. Any later run (a refresh, a task closing) fetches.
  const firstRun = React.useRef<string | null>(null);
  return React.useCallback((url: string | null): "skip" | "mismatch" | "none" => {
    if (url && firstRun.current === url) return "skip";
    const p = pending.current;
    if (!p || !url) return "none";
    pending.current = undefined;
    p.take();
    if (!p.accepts(url)) return "mismatch";
    // A kept page: its data is already on screen; refresh it quietly.
    if (p.fresh === false) return "none";
    firstRun.current = url;
    setTimeout(() => {
      firstRun.current = null;
    }, 0);
    return "skip";
  }, []);
}
