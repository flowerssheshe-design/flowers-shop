"use client";

// How many of each bouquet every stall gets: a line per bouquet, tap it for
// − / + per stall. Every change saves by itself. The stall's website orders are
// on top of these numbers and always stay whole.
// Used on Friday's page and by "חלוקה לדוכנים" during the week.

import * as React from "react";
import { Box, Btn, Muted, Stepper } from "@/components/staff/ui/kit";
import { OpenRow } from "@/components/staff/ui/OpenRow";
import { SaveNote } from "@/components/staff/ui/autosave";
import type { useUndo } from "@/components/staff/ui/UndoBar";
import { opsFetch } from "@/lib/staff/ops/client";
import { splitByWeights } from "@/lib/staff/ops/stall-split";
import { createSaveQueue, type SaveQueue, type SaveStatus } from "@/lib/staff/owner/save-queue";
import { changedAmounts, rebaseAmounts, resumeAmounts, type Amounts } from "@/lib/staff/work/friday";

export type SplitProduct = {
  id: string;
  title: string;
  live: number;
  /** Before the lock: what there is to split (ordered from the supplier minus website orders). */
  toSplit?: number;
  /** Before the lock: each stall's free part as planned from what was ordered. */
  planned?: Record<string, number>;
  stallFree: Record<string, number>;
  pickups: Record<string, number>;
  undistributed: number;
  suggested?: Record<string, number>;
  ordered?: number;
  webSold?: number;
};
export type SplitData = { mode?: string; lockedAt: string | null; stalls: { id: string; name: string }[]; products: SplitProduct[] };

const SPLIT_URL = "/api/staff/inventory/split";
const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + (b || 0), 0);
const poolOf = (p: SplitProduct) => p.toSplit ?? p.live;
const copy = (a: Amounts): Amounts => JSON.parse(JSON.stringify(a));

/** The numbers on the screen, as the server gave them: before the lock the plan, after it what each stall still has. */
export function amountsOf(d: SplitData): Amounts {
  return Object.fromEntries(
    d.products.map((p) => {
      const row = d.lockedAt ? p.stallFree : p.planned ?? p.stallFree;
      return [p.id, Object.fromEntries(d.stalls.map((s) => [s.id, row[s.id] ?? 0]))];
    }),
  );
}

export type SplitDraft = ReturnType<typeof useSplitDraft>;

/**
 * The split being changed. After the lock a save sends what was seen and what
 * is wanted, and only the difference moves: when an answer is lost, the numbers
 * are loaded again first, so no change is ever done twice.
 */
export function useSplitDraft(data: SplitData, opts: { undo?: ReturnType<typeof useUndo>; onSaved?: (d: SplitData) => void } = {}) {
  const [view, setView] = React.useState<{ base: SplitData; want: Amounts }>(() => ({ base: data, want: amountsOf(data) }));
  const [status, setStatus] = React.useState<SaveStatus>("idle");
  const [error, setError] = React.useState<string | null>(null);
  const now = React.useRef(view);
  const cb = React.useRef(opts);
  cb.current = opts;
  const lost = React.useRef(false);
  /** What the save with the lost answer asked for. */
  const tried = React.useRef<Amounts | undefined>(undefined);
  const quietUntil = React.useRef(0);
  const before = React.useRef<Amounts | null>(null);
  const undoing = React.useRef(false);
  const queue = React.useRef<SaveQueue | null>(null);

  const put = React.useCallback((next: { base?: SplitData; want?: Amounts }) => {
    now.current = { ...now.current, ...next };
    setView(now.current);
  }, []);

  queue.current ??= createSaveQueue<Amounts, { fresh: SplitData; sent: Amounts }>({
    delay: 700,
    read: (must, afterFailure) => {
      const { base, want } = now.current;
      const changed = Object.keys(changedAmounts(amountsOf(base), want)).length > 0;
      return changed || afterFailure || (must && (lost.current || !base.lockedAt)) ? copy(want) : null;
    },
    send: async (draft) => {
      let sent = draft;
      try {
        if (lost.current && now.current.base.lockedAt) {
          const seen = amountsOf(now.current.base);
          const fresh = await opsFetch<SplitData>(SPLIT_URL);
          sent = resumeAmounts(seen, draft, amountsOf(fresh), tried.current);
          put({ base: fresh, want: rebaseAmounts(draft, now.current.want, sent) });
          if (Object.keys(changedAmounts(amountsOf(fresh), sent)).length === 0) return { fresh, sent };
        }
        const base = now.current.base;
        const seen = amountsOf(base);
        // Before the lock the whole split is saved together; after it, only the bouquets that changed.
        const distribution = base.lockedAt ? changedAmounts(seen, sent) : sent;
        const body = { distribution, seen: Object.fromEntries(Object.keys(distribution).map((pid) => [pid, seen[pid] ?? {}])) };
        tried.current = copy(sent);
        return { fresh: await opsFetch<SplitData>(SPLIT_URL, { method: "PUT", body }), sent };
      } catch (e) {
        lost.current = true;
        throw e;
      }
    },
    onSaved: ({ fresh, sent }) => {
      lost.current = false;
      tried.current = undefined;
      quietUntil.current = Date.now() + 4000;
      put({ base: fresh, want: rebaseAmounts(sent, now.current.want, amountsOf(fresh)) });
    },
    onStatus: (s, e) => {
      setStatus(s);
      setError(e);
    },
    onSettled: () => {
      const from = before.current;
      const to = copy(now.current.want);
      before.current = null;
      cb.current.onSaved?.(now.current.base);
      if (undoing.current || !from || JSON.stringify(from) === JSON.stringify(to)) return;
      cb.current.undo?.show("החלוקה נשמרה ✓", async () => {
        undoing.current = true;
        put({ want: rebaseAmounts(to, from, now.current.want) });
        queue.current?.change(true);
        await queue.current?.finish();
        undoing.current = false;
      });
    },
  });

  // A background refresh: the same changes, on top of the new numbers. Not while
  // a save is on its way, and not an answer that left before the last save.
  React.useEffect(() => {
    if (data === now.current.base || queue.current?.running() || lost.current || Date.now() < quietUntil.current) return;
    put({ base: data, want: rebaseAmounts(amountsOf(now.current.base), now.current.want, amountsOf(data)) });
  }, [data, put]);

  React.useEffect(() => {
    if (status !== "saved") return;
    const t = window.setTimeout(() => setStatus((s) => (s === "saved" ? "idle" : s)), 2500);
    return () => window.clearTimeout(t);
  }, [status]);

  React.useEffect(() => {
    const q = queue.current;
    const hidden = () => document.visibilityState === "hidden" && q?.flushTyped();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      q?.flushTyped();
    };
  }, []);

  const { base, want } = view;
  const locked = Boolean(base.lockedAt);
  const left = (p: SplitProduct) => (locked ? p.undistributed - (sum(want[p.id]) - sum(p.stallFree)) : poolOf(p) - sum(want[p.id]));
  const change = (next: Amounts, at: boolean) => {
    before.current ??= copy(now.current.want);
    put({ want: next });
    queue.current?.change(at);
  };
  /** What is left of a bouquet, by how the stalls usually sell (evenly when nothing is known). */
  const filled = (p: SplitProduct): Record<string, number> => {
    const row = now.current.want[p.id] ?? {};
    const more = left(p);
    if (more <= 0) return row;
    const known = base.stalls.map((s) => p.suggested?.[s.id] ?? 0);
    const parts = splitByWeights(more, sum(Object.fromEntries(known.map((n, i) => [i, n]))) > 0 ? known : known.map(() => 1));
    return Object.fromEntries(base.stalls.map((s, i) => [s.id, (row[s.id] ?? 0) + parts[i]]));
  };
  const products = base.products.filter((p) => poolOf(p) > 0 || sum(p.stallFree) > 0 || (p.ordered ?? 0) > 0 || (locked && p.undistributed > 0));
  return {
    base,
    want,
    locked,
    products,
    left,
    totalLeft: products.reduce((n, p) => n + Math.max(0, left(p)), 0),
    set: (pid: string, sid: string, n: number) => change({ ...now.current.want, [pid]: { ...now.current.want[pid], [sid]: n } }, false),
    fill: (list: SplitProduct[]) => change({ ...now.current.want, ...Object.fromEntries(list.map((p) => [p.id, filled(p)])) }, true),
    /** The whole split as suggested from past weeks. */
    suggest: () =>
      change(
        { ...now.current.want, ...Object.fromEntries(products.filter((p) => sum(p.suggested) > 0).map((p) => [p.id, Object.fromEntries(base.stalls.map((s) => [s.id, p.suggested![s.id] ?? 0]))])) },
        true,
      ),
    /** Saves the split as it is on the screen, also when nothing was changed. */
    approve: () => queue.current?.force(),
    finish: () => queue.current?.finish() ?? Promise.resolve(true),
    status,
    error,
    retry: () => queue.current?.flush(),
  };
}

/** The lines themselves, with no frame of their own. */
export function SplitLines({ draft }: { draft: SplitDraft }) {
  const [open, setOpen] = React.useState<string | null>(null);
  const { base, want, products, left, locked } = draft;
  if (products.length === 0) return <Muted className="py-3">אין זרים לחלק השבוע</Muted>;
  return (
    <>
      {products.map((p) => {
        const rest = left(p);
        return (
          <OpenRow
            key={p.id}
            title={p.title}
            sub={
              // What really goes to each stall: its free ones and its orders.
              open !== p.id && sum(want[p.id]) + sum(p.pickups) > 0 ? (
                <span className="whitespace-normal">
                  {base.stalls.map((s) => `${s.name.replace(/^דוכן /, "")} ${(want[p.id]?.[s.id] ?? 0) + (p.pickups[s.id] ?? 0)}`).join(" · ")}
                </span>
              ) : undefined
            }
            open={open === p.id}
            onToggle={() => setOpen(open === p.id ? null : p.id)}
            end={
              rest === 0 ? (
                <span className="text-success">חולקו ✓</span>
              ) : rest > 0 ? (
                <span className="font-medium">נשארו {rest}</span>
              ) : (
                <span className="font-medium text-attention-ink">{-rest} יותר מדי</span>
              )
            }
          >
            {!locked && (p.ordered ?? 0) > 0 && (
              <Muted className="pb-1">
                הוזמנו {p.ordered}
                {(p.webSold ?? 0) > 0 && `, ${p.webSold} מהם נמכרו באתר`}
              </Muted>
            )}
            {base.stalls.map((s) => {
              const n = want[p.id]?.[s.id] ?? 0;
              const orders = p.pickups[s.id] ?? 0;
              return (
                <div key={s.id} className="flex min-h-[52px] items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate">{s.name}</span>
                    {orders > 0 && <span className="block text-sm text-muted-foreground">ועוד {orders} להזמנות, ביחד {n + orders}</span>}
                  </span>
                  <Stepper label={`${p.title} ב${s.name}`} value={n} max={n + Math.max(0, rest)} onChange={(x) => draft.set(p.id, s.id, x)} />
                </div>
              );
            })}
            {rest > 0 && (
              <Btn small tone="outline" className="mt-1" onClick={() => draft.fill([p])}>
                לחלק את ה-{rest} שנשארו
              </Btn>
            )}
          </OpenRow>
        );
      })}
    </>
  );
}

/** What is still not given to a stall, with one tap to split it all, and how the saving goes. */
export function SplitFoot({ draft }: { draft: SplitDraft }) {
  if (draft.totalLeft === 0 && draft.status !== "error") return null;
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-3">
      {draft.totalLeft > 0 && (
        <button
          type="button"
          onClick={() => draft.fill(draft.products.filter((p) => draft.left(p) > 0))}
          className="min-h-11 text-sm font-medium underline underline-offset-2"
        >
          לחלק את כל מה שנשאר ({draft.totalLeft})
        </button>
      )}
      <SaveNote field={draft} />
    </div>
  );
}

export function SplitBoxed({ draft }: { draft: SplitDraft }) {
  return (
    <>
      <Box className="py-0">
        <SplitLines draft={draft} />
      </Box>
      <SplitFoot draft={draft} />
    </>
  );
}
