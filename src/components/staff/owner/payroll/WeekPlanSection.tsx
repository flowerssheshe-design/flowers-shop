"use client";

// "ניהול השבוע" inside "שכר" (owner, 2026-12-28): who works this Friday, how many
// hours, and what it costs. The total and its ring on top, then a row per place
// that opens where it is. No save button: every change saves on its own, with an undo. The sums and what is sent are in
// lib/staff/owner/week-plan-view.ts, the order of saving in save-queue.ts.

import * as React from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Undo2, X } from "lucide-react";
import { ErrorState, LoadingState } from "@/components/staff/owner/shared";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Box, Muted, Warn, ils } from "@/components/staff/ui/kit";
import { T } from "@/lib/staff/labels";
import { createSaveQueue, type SaveStatus } from "@/lib/staff/owner/save-queue";
import type { WeekPlan, WeekPlanKind, WeekPlanPerson } from "@/lib/staff/owner/week-plan-types";
import {
  afterSave,
  cleanAmount,
  costSlices,
  createWeekSender,
  editsBack,
  editsLeft,
  isOtherWeek,
  lostText,
  pickPerson,
  rebaseEdits,
  rememberGood,
  shortNames,
  takeActual,
  toSave,
  viewPlan,
  weekPlanTotal,
  type GoodRows,
  type PlanEdits,
  type PlanView,
  type SlotEdit,
  type SlotView,
  type WeekSaveInput,
  type WeekSaveResult,
} from "@/lib/staff/owner/week-plan-view";
import { staffing } from "@/lib/staff/owner/week-now";
import { useStaffRefresh } from "@/lib/staff/refresh";
import { addDays } from "@/lib/staff/week";
import { cn } from "@/lib/utils";
import { askedFirst, type Asker } from "@/lib/staff/work/friday-requests";
import { FoldRow, Head, Lead, PartLine, SOFT_FIELD, Swatch } from "./FlowParts";
import { COLORS, Donut, OTHERS } from "./SummarySection";
import { WeekTasks } from "./WeekTasks";
import { WhoCanWork, useWorkRequests } from "./WhoCanWork";

const API = "/api/staff/payroll/week";
const UNDO_MS = 7000;
const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

// The last plan per week for this browser tab: coming back shows it at once, then refreshes.
const kept = new Map<string, WeekPlan>();
// Saves that still run after leaving the page: the next visit loads only after them.
let leftBehind: Promise<unknown> | null = null;

async function answerOf(url: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new Error(T.networkError);
  }
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function getPlan(week: string | null): Promise<WeekPlan> {
  const { status, body } = await answerOf(week ? `${API}?week=${week}` : API);
  const error = (body as { error?: unknown } | null)?.error;
  if (status !== 200 || !body) throw new Error(typeof error === "string" && error ? error : T.loadError);
  return body as WeekPlan;
}

/**
 * `active` is false while another part of the pay page is on screen: this part
 * stays mounted. `onSaved` runs once saving is quiet again. `show`: open the
 * first empty place, or go to who asked to work; once, on the current week.
 */
export function WeekPlanSection({ active, onSaved, show }: { active: boolean; onSaved: () => void; show?: "missing" | "askers" }) {
  /** null = the current week, as the server knows it. */
  const [week, setWeek] = React.useState<string | null>(null);
  const [current, setCurrent] = React.useState<string | null>(null);
  const [goTo, setGoTo] = React.useState(show ?? null);
  return (
    <WeekEditor
      key={week ?? "current"}
      week={week}
      current={current}
      active={active}
      goTo={goTo}
      onThere={() => setGoTo(null)}
      onCurrent={setCurrent}
      onWeek={(w) => setWeek(w === current ? null : w)}
      onSaved={onSaved}
    />
  );
}

type Undo = { back: PlanEdits; label: string; field: string };

/** The week's data, the edits on top of it, and saving them. While `typing`, the undo waits. */
function useWeekPlan(week: string | null, current: string | null, active: boolean, onSaved: () => void, typing: boolean) {
  const cacheKey = week ?? "current";
  const [plan, setPlanState] = React.useState<WeekPlan | null>(() => kept.get(cacheKey) ?? null);
  const [edits, setEditsState] = React.useState<PlanEdits>({});
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<{ is: SaveStatus; error: string | null }>({ is: "idle", error: null });
  const [undo, setUndoState] = React.useState<Undo | null>(null);
  /** What the owner should know about the last save, until it is closed or something else is changed. */
  const [notice, setNotice] = React.useState<string | null>(null);

  const isReadOnly = (p: WeekPlan | null) => p !== null && (p.closed || (!p.isCurrentWeek && current !== null && p.weekStart < current));

  // The latest values, read when something is sent and not when it was drawn.
  const now = React.useRef({ plan, edits, good: {} as GoodRows, undo: null as Undo | null, off: [] as string[], refused: false, puts: 0, loads: 0, isReadOnly, onSaved });
  now.current.isReadOnly = isReadOnly;
  now.current.onSaved = onSaved;

  const setPlan = React.useCallback(
    (p: WeekPlan) => {
      now.current.plan = p;
      kept.set(cacheKey, p);
      setPlanState(p);
    },
    [cacheKey],
  );
  const setEdits = React.useCallback((e: PlanEdits) => {
    now.current.edits = e;
    setEditsState(e);
  }, []);
  const setUndo = React.useCallback((u: Undo | null) => {
    now.current.undo = u;
    setUndoState(u);
  }, []);

  const [queue] = React.useState(() => {
    const sender = createWeekSender({
      get: getPlan,
      // keepalive: it also arrives when the page closes right after.
      put: (body) =>
        answerOf(`${API}?week=${body.week}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          keepalive: true,
        }),
      failText: T.saveError,
    });
    const q = createSaveQueue<WeekSaveInput, WeekSaveResult>({
      read: (must, afterFailure) => {
        const { plan: p, edits: e, good, off } = now.current;
        if (!p || now.current.isReadOnly(p)) return null;
        // After a failure part of it may be saved: the sender reads the week again before it decides.
        if (afterFailure || toSave(p, e, good, must, off)) return { plan: p, edits: e, good, reprice: must, off, afterFailure };
        setEdits(editsLeft(p, e, e));
        return null;
      },
      send: (input) => {
        now.current.puts++;
        return sender(input);
      },
      onSaved: (saved, sent) => {
        // The week turned over meanwhile: this answer is about the one before.
        if (now.current.plan?.weekStart !== saved.plan.weekStart) return;
        now.current.off = now.current.off.filter((id) => !sent.off?.includes(id));
        setEdits(afterSave(now.current.plan, saved, now.current.edits));
        setPlan(saved.plan);
        now.current.refused = saved.notice !== null;
        if (saved.notice) {
          setNotice(`לא הכול נשמר. ${saved.notice}`);
          setUndo(null);
        } else if (saved.plan.unsplitRemoved) setNotice(`${ils(saved.plan.unsplitRemoved)} בתקציב לא חולקו לאף אחד, אז הם ירדו מהעלות`);
      },
      onStatus: (is, error) => setStatus({ is, error }),
      onSettled: () => now.current.onSaved(),
    });
    // Nothing is sent before the first load ends: what is kept from before may be old.
    q.hold(true);
    return q;
  });

  const load = React.useCallback(async () => {
    const mine = ++now.current.loads;
    setLoadError(null);
    try {
      if (leftBehind) await leftBehind;
      const puts = now.current.puts;
      const fresh = await getPlan(week);
      if (mine !== now.current.loads) return;
      // A save that ran meanwhile brought newer data than this answer.
      if (puts !== now.current.puts || queue.running()) return;
      const old = now.current.plan;
      if (isOtherWeek(old, fresh)) {
        // The week turned over: nothing of the old one may be saved on the new one.
        setEdits({});
        setUndo(null);
        setNotice(null);
        now.current.good = {};
        now.current.off = [];
        queue.cancel();
      } else if (old && Object.keys(now.current.edits).length > 0) {
        const { edits: still, lost } = rebaseEdits(old, fresh, now.current.edits);
        setEdits(still);
        if (lost.length > 0) {
          setNotice(lostText(lost));
          setUndo(null);
        }
      }
      setPlan(fresh);
    } catch (e) {
      if (mine === now.current.loads) setLoadError(e instanceof Error ? e.message : T.loadError);
    } finally {
      if (mine === now.current.loads) queue.hold(false);
    }
  }, [week, queue, setPlan, setEdits, setUndo]);

  React.useEffect(() => void load(), [load]);
  useStaffRefresh(load);

  // Another part of the pay page: save now; on coming back the pay may have changed there.
  const wasActive = React.useRef(active);
  React.useEffect(() => {
    if (active && !wasActive.current) void load();
    if (!active && wasActive.current) queue.flush();
    wasActive.current = active;
  }, [active, load, queue]);

  // Leaving the page (or the phone goes to another app): don't wait for the quiet moment.
  React.useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") queue.flushTyped();
    };
    const onLeave = () => queue.flushTyped();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      const rest = Promise.all([leftBehind, queue.finish()]);
      leftBehind = rest;
      void rest.then(() => {
        if (leftBehind === rest) leftBehind = null;
      });
    };
  }, [queue]);

  React.useEffect(() => {
    if (!undo || typing) return;
    const t = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(t);
  }, [undo, edits, typing, setUndo]);

  /** One change by the owner. `field` groups the keys of one amount into one undo. */
  const change = (next: (plan: WeekPlan, edits: PlanEdits) => PlanEdits, label: string, field: string, instant: boolean) => {
    const { plan: p, edits: e, undo: u } = now.current;
    if (!p) return;
    const before = viewPlan(p, e, false);
    const after = next(p, e);
    now.current.good = rememberGood(before, now.current.good);
    if (instant || u?.field !== field) {
      const keys = Object.keys(after).filter((k) => after[k] !== e[k]);
      setUndo({ back: editsBack(before, keys), label, field });
    }
    setNotice(null);
    setEdits(after);
    queue.change(instant);
  };

  return {
    plan,
    edits,
    loadError,
    status,
    undo,
    notice,
    closeNotice: () => setNotice(null),
    queue,
    /** Saves what waits. False when it failed, or when a row was refused and the owner has to see it. */
    finish: async () => {
      now.current.refused = false;
      return (await queue.finish()) && !now.current.refused;
    },
    load,
    readOnly: isReadOnly(plan),
    change,
    takeBack: () => {
      const { plan: p, edits: e, undo: u, good } = now.current;
      if (!p || !u) return;
      now.current.good = rememberGood(viewPlan(p, e, false), good);
      setEdits({ ...e, ...u.back });
      setUndo(null);
      queue.change(true);
    },
    /** Take off the budget money of someone who has no place on Friday. */
    removeElsewhere: (id: string) => {
      now.current.off = [...now.current.off, id];
      setNotice(null);
      queue.change(true);
    },
    /** Leaving a field: save it now, and "12." becomes "12" when it is already saved. */
    leaveField: () => {
      queue.flushTyped();
      const { plan: p, edits: e } = now.current;
      if (p && !queue.running() && toSave(p, e, now.current.good) === null) setEdits(editsLeft(p, e, e, true));
    },
  };
}

/**
 * Keeps the open row where it is while something above it changes height (the
 * ring appears with the first person, the row that was open before folds).
 */
function useSteadyRow(open: string | null) {
  const row = React.useRef<HTMLDivElement>(null);
  /** Where the open row was last drawn, from the top of the page. */
  const last = React.useRef<number | null>(null);
  const topOf = (el: HTMLElement) => el.getBoundingClientRect().top + window.scrollY;
  React.useLayoutEffect(() => {
    const el = row.current;
    if (!el || el.offsetParent === null) {
      last.current = null;
      return;
    }
    const top = topOf(el);
    const moved = last.current === null ? 0 : top - last.current;
    last.current = top;
    if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: "instant" });
  });
  /** Before `el` opens: it stays under the finger. */
  const hold = (el: HTMLElement | null) => {
    last.current = el && open !== null ? topOf(el) : null;
  };
  return { row, hold };
}

/** The open row: by its key, and by its place for when saving gave the row another key. */
type OpenRow = { key: string; kind: WeekPlanKind; stallId: string | null; nth: number };

const samePlace = (slots: SlotView[], x: Pick<OpenRow, "kind" | "stallId">) => slots.filter((s) => s.slot.kind === x.kind && s.slot.stallId === x.stallId);

function openKeyOf(open: OpenRow | "fixed" | null, slots: SlotView[]): string | null {
  if (open === null || open === "fixed") return open;
  return slots.some((s) => s.slot.key === open.key) ? open.key : samePlace(slots, open)[open.nth]?.slot.key ?? null;
}

/** Leaving a field that is about to go away, so what was typed there is saved as on any leaving. */
function leaveInput() {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
}

function WeekEditor({
  week,
  current,
  active,
  goTo,
  onThere,
  onCurrent,
  onWeek,
  onSaved,
}: {
  week: string | null;
  current: string | null;
  active: boolean;
  goTo: "missing" | "askers" | null;
  onThere: () => void;
  onCurrent: (weekStart: string) => void;
  onWeek: (weekStart: string) => void;
  onSaved: () => void;
}) {
  /** A field in the list is in use: nothing floats over it. */
  const [typing, setTyping] = React.useState(false);
  const { plan, edits, loadError, status, undo, notice, closeNotice, queue, finish, load, readOnly, change, takeBack, removeElsewhere, leaveField } = useWeekPlan(week, current, active, onSaved, typing);
  const [moving, setMoving] = React.useState(false);
  /** One row open at a time: a place, or the fixed weekly pay. */
  const [opened, setOpened] = React.useState<OpenRow | "fixed" | null>(null);

  const currentStart = plan?.isCurrentWeek ? plan.weekStart : null;
  React.useEffect(() => {
    if (currentStart) onCurrent(currentStart);
  }, [currentStart, onCurrent]);

  const shown = week ?? plan?.weekStart ?? current;
  const view = React.useMemo(() => (plan ? viewPlan(plan, edits, readOnly) : null), [plan, edits, readOnly]);
  const names = React.useMemo(() => shortNames(plan?.people ?? []), [plan]);

  const open = openKeyOf(opened, view?.slots ?? []);
  const { row, hold } = useSteadyRow(open);
  const requests = useWorkRequests(plan?.friday ?? null);

  // What opens (and the hours that appear with a person) is brought into view if it is under the tabs.
  const openPerson = view?.slots.find((s) => s.slot.key === open)?.employeeId ?? null;
  React.useEffect(() => {
    if (open !== null) row.current?.scrollIntoView?.({ block: "nearest" });
  }, [open, openPerson, row]);

  // Sent here from "השבוע" to one thing: open it, once, when its data is in.
  const askersRef = React.useRef<HTMLDivElement>(null);
  const there = goTo === "missing" ? plan !== null && view !== null : goTo === "askers" ? plan !== null && requests.people !== null : false;
  React.useEffect(() => {
    if (!there) return;
    onThere();
    if (goTo === "askers") {
      askersRef.current?.scrollIntoView?.({ block: "start" });
      return;
    }
    const s = plan ? staffing(plan).missing[0] : undefined;
    if (s) setOpened({ key: s.slot.key, kind: s.slot.kind, stallId: s.slot.stallId, nth: samePlace(view!.slots, s.slot).findIndex((x) => x.slot.key === s.slot.key) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the data is in
  }, [there]);

  /** Saves first. If that fails it stays here once; a second tap leaves anyway. */
  async function goWeek(to: string) {
    leaveInput();
    if (status.is !== "error" && !notice) {
      setMoving(true);
      const ok = await finish();
      setMoving(false);
      if (!ok) return;
    }
    onWeek(to);
  }

  const toggle = (s: SlotView | null) => (el: HTMLElement | null) => {
    leaveInput();
    hold(el);
    if (open === (s?.slot.key ?? "fixed")) setOpened(null);
    else if (s === null) setOpened("fixed");
    else setOpened({ key: s.slot.key, kind: s.slot.kind, stallId: s.slot.stallId, nth: samePlace(view?.slots ?? [], s.slot).indexOf(s) });
  };

  const busy = status.is === "saving" || status.is === "waiting";
  const failed = status.is === "error";
  const pickupId = view?.slots.find((s) => s.slot.kind === "supply")?.employeeId ?? null;
  const pickup = plan?.people.find((p) => p.id === pickupId && p.kinds.includes("fold")) ?? null;
  const missing = readOnly ? 0 : view?.slots.filter((s) => s.missing).length ?? 0;
  const fixed = plan ? plan.fixed.reduce((a, f) => a + f.amount, 0) + plan.elsewhere + (plan.unsplit ?? 0) : 0;
  /** Asked once more before it goes: there is no undo for it. */
  const [asked, setAsked] = React.useState<string | null>(null);

  return (
    <div className="flex flex-col gap-3 pb-[env(safe-area-inset-bottom)]">
      {/* Stays on top while scrolling, so it is always clear that things are saved. */}
      <div className="sticky top-0 z-20 -mx-4 flex items-center gap-1 bg-background px-3 py-1 lg:top-14 lg:mx-0 lg:px-0">
        <IconButton label="השבוע הקודם" disabled={!shown || !current || moving} onClick={() => shown && void goWeek(addDays(shown, -7))} className="hover:bg-accent disabled:opacity-40">
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </IconButton>
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5 whitespace-nowrap">
          <b className="text-lg font-medium tabular-nums">{shown ? `שישי ${dm(addDays(shown, 5))}` : "שישי"}</b>
          <span className="truncate text-sm text-muted-foreground">
            {plan?.closed ? "נסגר" : readOnly ? "לצפייה בלבד" : shown && current ? (shown === current ? "השבוע" : "השבוע הבא") : ""}
          </span>
        </div>
        {/* Always the same place and width, so nothing moves when it changes. */}
        <SaveStatusText className="w-14 shrink-0 whitespace-nowrap text-end text-[13px]" busy={busy} failed={failed} problem={view?.problem ?? null} saved={status.is === "saved"} />
        <IconButton label="השבוע הבא" disabled={!shown || !current || shown > current || moving} onClick={() => shown && void goWeek(addDays(shown, 7))} className="hover:bg-accent disabled:opacity-40">
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </IconButton>
      </div>

      {plan && view ? (
        // A computer: who works on one side, what it costs on the other.
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start lg:gap-8">
          <div className="flex min-w-0 flex-col gap-1 px-1 lg:order-last lg:px-0">
            <Cost plan={plan} view={view} names={names} readOnly={readOnly} />
            {!readOnly && view.outdated && Object.keys(edits).length === 0 && !busy && !failed && (
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0">השכר השתנה מאז השיבוץ</span>
                <button type="button" onClick={queue.force} className="min-h-11 shrink-0 font-medium underline underline-offset-2">
                  לעדכן סכומים
                </button>
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            {!readOnly && view.slots.some((s) => s.actual) && (
              <div className="flex items-center justify-between gap-3 px-1 text-sm lg:px-0">
                <span className="min-w-0">יש דוכנים שנסגרו בשעה אחרת</span>
                <button
                  type="button"
                  onClick={() => {
                    leaveInput();
                    change((p, e) => takeActual(viewPlan(p, e, false), e), "שעות בפועל", "actual", true);
                  }}
                  className="min-h-11 shrink-0 font-medium underline underline-offset-2"
                >
                  לעדכן הכול
                </button>
              </div>
            )}
            <Head end={view.problem ? <span className="text-attention-ink">{view.problem}</span> : missing > 0 ? <span className="text-attention-ink">{missing === 1 ? "חסר מוכר אחד" : `חסרים ${missing} מוכרים`}</span> : null}>מי עובד בשישי</Head>
            <fieldset
              disabled={moving}
              className="min-w-0"
              onFocus={(e) => setTyping(e.target instanceof HTMLInputElement)}
              onBlur={() => setTyping(false)}
            >
              <Box className="py-0.5">
                {!view.slots.some((s) => s.slot.kind === "stall") && <Muted className="py-3">אין דוכנים פעילים בשישי הזה</Muted>}
                {view.slots.map((s) => (
                  <SlotRow
                    key={s.slot.key}
                    view={s}
                    people={plan.people}
                    askers={requests.people}
                    elsewhere={view.slots.filter((x) => x !== s && x.employeeId !== null)}
                    names={names}
                    readOnly={readOnly}
                    unsaved={failed && s.slot.key in edits}
                    pickup={s.slot.kind === "fold" ? pickup : null}
                    open={open === s.slot.key}
                    rowRef={open === s.slot.key ? row : undefined}
                    onToggle={toggle(s)}
                    onPerson={(id) => {
                      leaveInput();
                      change((p, e) => pickPerson(p, e, s.slot, id), s.slot.label, `${s.slot.key}:who`, true);
                    }}
                    onEdit={(edit, instant = false) =>
                      change((_p, e) => ({ ...e, [s.slot.key]: { ...e[s.slot.key], ...edit } }), s.slot.label, `${s.slot.key}:${Object.keys(edit).join()}`, instant)
                    }
                    onActual={() => {
                      leaveInput();
                      change((p, e) => takeActual(viewPlan(p, e, false), e, s.slot.key), s.slot.label, `${s.slot.key}:end`, true);
                    }}
                    onLeave={leaveField}
                  />
                ))}
                {fixed > 0 && (
                  <FoldRow title="קבוע לשבוע" end={ils(fixed)} open={open === "fixed"} rowRef={open === "fixed" ? row : undefined} onToggle={toggle(null)}>
                    {plan.fixed.map((f, i) => (
                      <PartLine
                        key={`${f.id}:${i}`}
                        name={
                          <>
                            {f.name}
                            {f.label && <span className="text-muted-foreground"> · {f.label}</span>}
                          </>
                        }
                        amount={ils(f.amount)}
                      />
                    ))}
                    {(plan.elsewherePeople ?? []).map((x) => (
                      <div key={x.id} className="flex items-center">
                        <div className="min-w-0 flex-1">
                          <PartLine
                            name={
                              <>
                                {x.name}
                                <span className="text-muted-foreground"> · לא משובץ בשישי</span>
                              </>
                            }
                            amount={ils(x.amount)}
                          />
                        </div>
                        {!readOnly &&
                          (asked === x.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAsked(null);
                                removeElsewhere(x.id);
                              }}
                              className="min-h-11 shrink-0 px-2 text-sm font-medium text-attention-ink underline underline-offset-2"
                            >
                              להוריד?
                            </button>
                          ) : (
                            <IconButton label={`להוריד את השכר של ${x.name}`} onClick={() => setAsked(x.id)} className="hover:bg-accent">
                              <X className="h-4 w-4" aria-hidden="true" />
                            </IconButton>
                          ))}
                      </div>
                    ))}
                    {(plan.unsplit ?? 0) > 0 && <PartLine name="תקציב שעוד לא חולק" amount={ils(plan.unsplit!)} />}
                  </FoldRow>
                )}
              </Box>
            </fieldset>
            <div ref={askersRef} className="scroll-mt-16 lg:scroll-mt-32">
              <WhoCanWork
                requests={requests}
                readOnly={readOnly || moving}
                places={view.slots.map((s) => ({ key: s.slot.key, kind: s.slot.kind, label: s.slot.label, employeeId: s.employeeId, start: s.start, end: s.end }))}
                onAssign={(key, id) => {
                  const s = view.slots.find((x) => x.slot.key === key);
                  if (s) change((p, e) => pickPerson(p, e, s.slot, id), s.slot.label, `${key}:who`, true);
                }}
              />
            </div>
            <WeekTasks week={plan.weekStart} readOnly={readOnly || moving} />
          </div>

          {!readOnly && (failed || notice || (undo && !moving)) && (
            // Between the bottom tabs and the end of the page: scrolled to the end it covers nothing.
            <div
              className={cn(
                "pointer-events-none fixed inset-x-3 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex justify-center lg:bottom-6",
                typing && "max-lg:hidden",
              )}
            >
              {failed ? (
                <div className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-xl border border-attention bg-card pe-1 ps-3.5" role="alert">
                  <Warn className="min-w-0 py-1.5 leading-snug">לא נשמר. {status.error}</Warn>
                  <button type="button" onClick={queue.flush} className="min-h-11 shrink-0 px-2.5 text-sm font-medium underline underline-offset-2">
                    לנסות שוב
                  </button>
                </div>
              ) : undo && !moving ? (
                  <button type="button" onClick={takeBack} aria-label={`ביטול השינוי: ${undo.label}`} className="pointer-events-auto inline-flex min-h-11 max-w-[16rem] items-center">
                    <span className="inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm text-white">
                      <Undo2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="shrink-0 font-medium">ביטול</span>
                      <span className="truncate text-white/80">{undo.label}</span>
                    </span>
                  </button>
              ) : (
                notice && (
                <div className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-xl border border-attention bg-card pe-1 ps-3.5" role="alert">
                  <Warn className="min-w-0 py-1.5 leading-snug">{notice}</Warn>
                  <button type="button" onClick={closeNotice} className="min-h-11 shrink-0 px-2.5 text-sm font-medium underline underline-offset-2">
                    הבנתי
                  </button>
                </div>
                )
              )}
            </div>
          )}
          {/* Room for the longer message at the end of the page. */}
          {(failed || notice) && !readOnly && <div className="h-12 lg:hidden" aria-hidden="true" />}
        </div>
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : (
        <LoadingState />
      )}
    </div>
  );
}

function SaveStatusText({ busy, failed, problem, saved, className }: { busy: boolean; failed: boolean; problem: string | null; saved: boolean; className: string }) {
  return (
    <span className={className} role="status">
      {failed ? (
        <span className="font-medium text-attention-ink">לא נשמר</span>
      ) : busy ? (
        <span className="text-muted-foreground">שומר…</span>
      ) : problem ? (
        <span className="text-attention-ink">
          לתקן<span className="sr-only">: {problem}</span>
        </span>
      ) : saved ? (
        <span className="inline-flex items-center gap-1 text-success">
          נשמר
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      ) : null}
    </span>
  );
}

/** What this Friday costs: the total, who it goes to, and the ring. Tap a slice for its share. */
function Cost({ plan, view, names, readOnly }: { plan: WeekPlan; view: PlanView; names: Map<string, string>; readOnly: boolean }) {
  // By name of slice, not by place: the order changes while typing.
  const [focus, setFocus] = React.useState<string | null>(null);
  const working = new Set(view.slots.flatMap((s) => (s.employeeId ? [s.employeeId] : [])));
  if (working.size === 0) return <Muted>{readOnly ? "אף אחד לא שובץ בשישי הזה" : "עוד לא נבחר מי עובד בשישי"}</Muted>;
  const slices = costSlices(plan, view).map((x, i) => ({
    ...x,
    label: names.get(x.key) ?? x.name,
    color: x.key === "others" ? OTHERS : COLORS[i % COLORS.length],
  }));
  const total = weekPlanTotal(plan, view);
  const without = plan.notIncluded ?? 0;
  const at = slices.findIndex((x) => x.key === focus);
  const picked = at < 0 ? null : at;
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <Lead label={view.forecast ? "צפי לשבוע" : "עלות השבוע"} value={ils(total)}>
          {view.forecast && <Muted className="text-[13px]">שכר לפי שעה מתעדכן לפי השעה שהדוכן נסגר</Muted>}
          {without > 0.01 && <Muted className="text-[13px]">בלי {ils(without)}: בונוסים, שכר לפי הזמנות ומשמרות בימים אחרים</Muted>}
        </Lead>
        <div className="mt-1.5">
          {slices.length === 0 && <Muted>עוד אין סכומים לשישי הזה</Muted>}
          {slices.map((x, i) => (
            <div key={x.key} className={cn("flex min-h-6 items-center justify-between gap-2 text-sm transition-opacity", picked !== null && picked !== i && "opacity-40")}>
              <span className="flex min-w-0 items-center gap-2">
                <Swatch color={x.color} />
                <span className="truncate">{x.label}</span>
              </span>
              <span className="shrink-0 tabular-nums">{ils(x.amount)}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="shrink-0 [&>div]:h-32 [&>div]:w-32">
        <Donut
          small
          slices={slices}
          total={total}
          top="בשישי"
          middle={String(working.size)}
          bottom={working.size === 1 ? "עובד" : "עובדים"}
          picked={picked}
          onPick={(i) => setFocus(i === null ? null : slices[i]?.key ?? null)}
          format={ils}
        />
      </div>
    </div>
  );
}

function hoursText(hours: number): string {
  const h = Math.round(hours * 100) / 100;
  return h === 1 ? "שעה אחת" : `${h} שעות`;
}

/** Up to this many people are shown as buttons; more than that is a list to choose from. */
const MAX_CHIPS = 8;

function SlotRow({
  view,
  people,
  askers,
  elsewhere,
  names,
  readOnly,
  unsaved,
  pickup,
  open,
  rowRef,
  onToggle,
  onPerson,
  onEdit,
  onActual,
  onLeave,
}: {
  view: SlotView;
  people: WeekPlanPerson[];
  /** Who asked to work this Friday; null = not known. */
  askers: Asker[] | null;
  /** The other places that already have someone. */
  elsewhere: SlotView[];
  names: Map<string, string>;
  readOnly: boolean;
  /** The last save failed with a change of this row in it. */
  unsaved: boolean;
  /** On the folding row: who does the pickup, if they can fold too. */
  pickup: WeekPlanPerson | null;
  open: boolean;
  rowRef?: React.Ref<HTMLDivElement>;
  onToggle: (row: HTMLElement | null) => void;
  onPerson: (id: string | null) => void;
  /** `instant` = a tap, saved at once; typing waits a moment. */
  onEdit: (change: SlotEdit, instant?: boolean) => void;
  /** Take the hour the stall really closed. */
  onActual: () => void;
  onLeave: () => void;
}) {
  const { slot, person, employeeId, pay, missing } = view;
  const empty = employeeId === null;
  const hasHours = slot.kind !== "courier" && !empty;
  const errorId = React.useId();
  const name = person?.name ?? "עובד לא פעיל";
  // Said on the row itself, so it is seen while folded too.
  const trouble = view.timeError ? "לתקן שעות" : view.overlapWith !== null ? `גם ב${view.overlapWith}` : unsaved ? "לא נשמר" : null;
  const showHours = hasHours && !open && (!readOnly || (slot.start && slot.end));
  const noAmount = view.amount === 0 && (pay.mode === "typed" || pay.mode === "unset");

  return (
    <FoldRow
      title={
        <>
          {slot.label}
          {missing && !readOnly && (
            <>
              <span className="ms-1.5 inline-block h-1.5 w-1.5 rounded-full bg-attention align-middle" aria-hidden="true" />
              <span className="sr-only"> (חסר מוכר)</span>
            </>
          )}
        </>
      }
      sub={
        (!empty || trouble) && (
          <>
            {!empty && <span className="truncate">{name}</span>}
            {!empty && (trouble || showHours) && <span aria-hidden="true">·</span>}
            {trouble ? (
              <span className="max-w-[65%] shrink-0 truncate text-attention-ink">{trouble}</span>
            ) : (
              showHours && (
                <bdi dir="ltr" className="shrink-0 tabular-nums">
                  {view.start}–{view.end}
                </bdi>
              )
            )}
          </>
        )
      }
      end={
        empty ? (
          <span className={readOnly ? "text-sm text-muted-foreground" : "text-attention-ink"}>{readOnly ? "לא נבחר" : "לבחור"}</span>
        ) : view.timeError ? (
          "—"
        ) : noAmount && !readOnly ? (
          <span className="text-sm text-muted-foreground">בלי סכום</span>
        ) : (
          ils(view.amount)
        )
      }
      endSub={open && pay.mode === "computed" && !view.timeError ? (view.outdated ? `לפי השכר היום ${ils(pay.type === "hourly" ? pay.hours * pay.rate : pay.rate)}` : pay.type === "hourly" ? `${view.forecast ? "צפי · " : ""}${hoursText(pay.hours)} × ${ils(pay.rate)}` : "קבוע למשמרת") : undefined}
      open={open && !readOnly}
      rowRef={rowRef}
      onToggle={readOnly ? undefined : onToggle}
    >
      <PersonChoice view={view} people={people} askers={askers} elsewhere={elsewhere} names={names} onPerson={onPerson} pickup={pickup} />

      {hasHours && (
        <div className="mt-1.5 flex items-center gap-2">
          <TimeField label={`${slot.label}, משעה`} value={view.start} bad={view.timeError !== null} errorId={errorId} onChange={(start) => onEdit({ start })} onLeave={onLeave} />
          <span className="shrink-0 text-sm text-muted-foreground">עד</span>
          <TimeField label={`${slot.label}, עד שעה`} value={view.end} bad={view.timeError !== null} errorId={errorId} onChange={(end) => onEdit({ end })} onLeave={onLeave} />
        </div>
      )}

      {view.actual && (
        <div className="mt-1 flex items-center justify-between gap-3 text-sm">
          <span className="min-w-0">
            נסגר ב-<bdi className="tabular-nums">{view.actual.end}</bdi> · {ils(view.actual.amount)}
          </span>
          <button type="button" onClick={onActual} className="min-h-11 shrink-0 font-medium underline underline-offset-2">
            לעדכן
          </button>
        </div>
      )}

      {pay.mode === "typed" && (
        <div className="mt-1.5 flex items-center justify-between gap-3">
          {slot.kind === "courier" && person?.courier != null && person.courier !== view.amount ? (
            <button type="button" onClick={() => (leaveInput(), onEdit({ amount: String(person.courier) }, true))} className="min-h-11 text-start text-sm underline underline-offset-2">
              הסכום הקבוע, {ils(person.courier)}
            </button>
          ) : (
            <Muted>{slot.kind === "stall" ? "לא נקבע שכר, כותבים סכום" : "סכום לשישי"}</Muted>
          )}
          <label className="flex shrink-0 items-center gap-1.5">
            <span aria-hidden="true">₪</span>
            <input
              type="text"
              inputMode="decimal"
              enterKeyHint="done"
              dir="ltr"
              value={pay.text}
              placeholder="0"
              onChange={(e) => onEdit({ amount: cleanAmount(e.target.value) })}
              onFocus={(e) => e.target.select()}
              onBlur={onLeave}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              aria-label={`שכר ל${slot.label}`}
              className={cn(SOFT_FIELD, "w-24 px-1")}
            />
          </label>
        </div>
      )}

      {view.timeError && (
        <div id={errorId} role="alert" className="pt-1.5">
          <Warn>{view.timeError}</Warn>
        </div>
      )}
      {view.overlapWith !== null && (
        <div role="alert" className="pt-1.5">
          <Warn>
            {name} כבר ב{view.overlapWith} באותן שעות. צריך לבחור מישהו אחר או לשנות שעות.
          </Warn>
        </div>
      )}
      {pay.mode === "unset" && <Muted className="pt-1.5">לא נקבע שכר לעבודה הזאת</Muted>}
    </FoldRow>
  );
}

/** Who does it: a button per person, and with many people a list. */
function PersonChoice({
  view,
  people,
  askers,
  elsewhere,
  names,
  pickup,
  onPerson,
}: {
  view: SlotView;
  people: WeekPlanPerson[];
  askers: Asker[] | null;
  elsewhere: SlotView[];
  names: Map<string, string>;
  pickup: WeekPlanPerson | null;
  onPerson: (id: string | null) => void;
}) {
  const { slot, person, employeeId } = view;
  // Someone who already sells at a stall is not offered for another one (owner, 2026-12-30).
  const selling = new Set(slot.kind === "stall" ? elsewhere.filter((s) => s.slot.kind === "stall").map((s) => s.employeeId) : []);
  const placed = new Set(elsewhere.map((s) => s.employeeId));
  // Whoever asked to work this Friday and has no place yet comes first.
  const { asked, others } = askedFirst(
    people.filter((p) => p.kinds.includes(slot.kind) && !selling.has(p.id)),
    slot.kind,
    (askers ?? []).filter((a) => !placed.has(a.id)),
  );
  const options = [...asked, ...others].map((p) => ({ id: p.id, short: names.get(p.id) ?? p.name, name: p.name, asked: asked.includes(p) }));
  if (employeeId !== null && !options.some((p) => p.id === employeeId)) {
    const name = person?.name ?? "עובד לא פעיל";
    options.unshift({ id: employeeId, short: name, name, asked: false });
  }
  if (options.length === 0 && selling.size > 0) return <Muted>כל המוכרים כבר משובצים</Muted>;
  if (options.length === 0) {
    return (
      <Muted className="flex items-center justify-between gap-3">
        אין עובדים לתפקיד הזה
        <Link href="/staff/team" className="inline-flex min-h-11 shrink-0 items-center text-foreground underline underline-offset-2">
          לצוות
        </Link>
      </Muted>
    );
  }

  if (options.length <= MAX_CHIPS) {
    const chip = (key: string, on: boolean, label: string, onClick: () => void, quiet = false, wants = false) => (
      <button key={key} type="button" aria-pressed={quiet ? undefined : on} onClick={onClick} className="inline-flex min-h-11 max-w-full items-center">
        <span
          className={cn(
            "inline-flex min-h-9 min-w-0 items-center rounded-full px-4 text-[15px] transition-colors",
            on ? "bg-primary font-medium text-white" : quiet ? "px-2 text-muted-foreground underline underline-offset-2" : "bg-line text-foreground",
          )}
        >
          <span className="truncate">{label}</span>
          {wants && (
            <span className={cn("ms-1.5 shrink-0 text-xs", !on && "text-success")}>
              <span className="sr-only">(</span>רוצה<span className="sr-only">)</span>
            </span>
          )}
        </span>
      </button>
    );
    return (
      <div role="group" aria-label={`מי ב${slot.label}`} className="flex flex-wrap gap-x-1.5">
        {/* A second tap on the chosen one changes nothing; taking them off has its own button. */}
        {options.map((p) => chip(p.id, p.id === employeeId, p.short, () => p.id !== employeeId && onPerson(p.id), false, p.asked))}
        {employeeId !== null && chip("none", false, "אף אחד", () => onPerson(null), true)}
      </div>
    );
  }

  return (
    <>
      <div className="relative">
        <select
          value={employeeId ?? ""}
          onChange={(e) => onPerson(e.target.value || null)}
          aria-label={`מי ב${slot.label}`}
          className={cn(SOFT_FIELD, "w-full appearance-none truncate pe-9 ps-3 text-start", employeeId === null && "text-attention-ink")}
        >
          <option value="">לבחור</option>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.asked ? `${p.name} · רוצה לעבוד` : p.name}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
      {pickup && employeeId === null && (
        <button type="button" onClick={() => onPerson(pickup.id)} className="min-h-11 text-sm underline underline-offset-2">
          גם {pickup.name}, כמו באיסוף
        </button>
      )}
    </>
  );
}

function TimeField({
  label,
  value,
  bad,
  errorId,
  onChange,
  onLeave,
}: {
  label: string;
  value: string;
  bad: boolean;
  errorId: string;
  onChange: (v: string) => void;
  onLeave: () => void;
}) {
  return (
    <input
      type="time"
      dir="ltr"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onLeave}
      aria-label={label}
      aria-invalid={bad}
      aria-describedby={bad ? errorId : undefined}
      className={cn(SOFT_FIELD, "max-w-[7.5rem] flex-1 px-2", bad && "border-attention")}
    />
  );
}
