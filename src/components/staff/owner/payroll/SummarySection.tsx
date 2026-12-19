"use client";

import * as React from "react";
import { Pill } from "@/components/staff/ui/kit";
import { formatILS } from "@/lib/utils";
import { paidSlices } from "@/lib/staff/owner/paid-slices";
import type { PayrollResponse } from "@/lib/staff/owner/pay-summary";
import { P } from "./labels";

type Period = "month" | "three" | "all";

/** Slice colors: the shop's own quiet tones; "others" is always grey. */
export const COLORS = ["#1E2934", "#2D5A3A", "#B5654A", "#C9A44C", "#7A8C9E"];
export const OTHERS = "#C9C4B8";

function monthStart(iso: string, back: number): string {
  const [y, m] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return d.toISOString().slice(0, 10);
}

/**
 * A ring of slices (SVG), the total in the middle. Also used by the orders
 * statistics, the money page, stalls and bouquets. A slice grows under the
 * mouse (owner, 2026-12-20) and shows its own name and amount in the middle;
 * with `onPick` a tap picks it as a filter (tap again to clear).
 */
export function Donut({
  slices,
  total,
  count,
  top = "שולם",
  middle,
  bottom,
  small = false,
  picked = null,
  onPick,
  format = formatILS,
}: {
  slices: { amount: number; color: string; label?: string }[];
  total: number;
  count?: number;
  top?: string;
  middle?: string;
  bottom?: string;
  /** Two rings side by side on a phone (the money page). */
  small?: boolean;
  picked?: number | null;
  onPick?: (index: number | null) => void;
  /** How a slice's amount shows in the middle (money by default). */
  format?: (n: number) => string;
}) {
  const [hover, setHover] = React.useState<number | null>(null);
  const r = 70;
  const c = 2 * Math.PI * r;
  let at = 0;
  const focus = hover ?? picked;
  const f = focus !== null && total > 0 ? slices[focus] : undefined;
  return (
    <div className={small ? "relative mx-auto h-36 w-36" : "relative mx-auto h-52 w-52"}>
      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" aria-hidden="true" onMouseLeave={() => setHover(null)}>
        <circle cx="90" cy="90" r={r} fill="none" stroke="#ECE8DE" strokeWidth="22" />
        {total > 0 &&
          slices.map((s, i) => {
            const len = (s.amount / total) * c;
            const gap = slices.length > 1 ? 2 : 0;
            const el = (
              <circle
                key={i}
                cx="90"
                cy="90"
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={focus === i ? 32 : 22}
                strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                strokeDashoffset={-at}
                opacity={focus === null || focus === i ? 1 : 0.4}
                pointerEvents="stroke"
                className={onPick ? "cursor-pointer transition-all duration-150" : "transition-all duration-150"}
                onMouseEnter={() => setHover(i)}
                onClick={onPick ? () => onPick(picked === i ? null : i) : undefined}
              />
            );
            at += len;
            return el;
          })}
      </svg>
      {/* With a slice picked, a tap in the middle shows everything again (owner, 2026-12-20). */}
      {onPick && picked !== null && (
        <button type="button" aria-label="הצג הכל" onClick={() => onPick(null)} className="absolute inset-[28%] rounded-full" />
      )}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
        {f ? (
          <>
            <span className="max-w-full truncate text-xs text-muted-foreground">{f.label ?? top}</span>
            <span className={small ? "text-base font-medium tabular-nums" : "text-2xl font-medium tabular-nums"}>{format(f.amount)}</span>
            <span className="text-xs text-muted-foreground">{Math.round((f.amount / total) * 100)}%</span>
          </>
        ) : (
          <>
            <span className="text-xs text-muted-foreground">{top}</span>
            <span className={small ? "text-base font-medium tabular-nums" : "text-2xl font-medium tabular-nums"}>{middle ?? formatILS(total)}</span>
            <span className="text-xs text-muted-foreground">{bottom ?? `${count ?? 0} עובדים`}</span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * "שולם עד עכשיו" (owner, 2026-12-09): a period, a pie of who got what with
 * the total in the middle, the legend, and short bars by week.
 */
export function SummarySection({ data }: { data: PayrollResponse }) {
  const s = data.summary;
  const [period, setPeriod] = React.useState<Period>("all");
  const today = data.week.weekStart;
  const from = period === "all" ? null : monthStart(today, period === "month" ? 0 : 2);
  const slices = paidSlices(s.people, from, 4, P.budgetRemainder).map((x, i) => ({
    ...x,
    color: x.key === "others" ? OTHERS : COLORS[i % COLORS.length],
  }));
  const total = slices.reduce((a, x) => a + x.amount, 0);
  // A picked slice (owner, 2026-12-20) filters the weekly bars to that person (or to "others").
  const [pick, setPick] = React.useState<number | null>(null);
  React.useEffect(() => setPick(null), [period]);
  const pickedKey = pick === null ? null : slices[pick]?.key ?? null;
  const topKeys = new Set(slices.filter((x) => x.key !== "others").map((x) => x.key));
  const weekOf = (weekStart: string, all: number) => {
    if (pickedKey === null) return all;
    const of = (k: string) => s.people.find((p) => p.key === k)?.byWeek[weekStart] ?? 0;
    if (pickedKey !== "others") return of(pickedKey);
    return s.people.filter((p) => !topKeys.has(p.key)).reduce((a, p) => a + (p.byWeek[weekStart] ?? 0), 0);
  };
  const people = s.people.filter((p) => p.kind === "employee" && Object.entries(p.byWeek).some(([w, n]) => n > 0 && (from === null || w >= from))).length;
  const weeks = [...s.weeks].reverse().map((w) => ({ ...w, total: weekOf(w.weekStart, w.total) }));
  const max = Math.max(1, ...weeks.map((w) => w.total));
  const avg = weeks.length ? weeks.reduce((a, w) => a + w.total, 0) / weeks.length : 0;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex justify-center gap-1.5" role="tablist" aria-label="תקופה">
        {(
          [
            ["month", "החודש"],
            ["three", "3 חודשים"],
            ["all", "מההתחלה"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={period === k} onClick={() => setPeriod(k)} className="inline-flex min-h-11 items-center">
            <Pill tone={period === k ? "ink" : "grey"} className="min-h-8 px-3.5 text-sm">
              {label}
            </Pill>
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card p-3.5">
        <Donut slices={slices.map((x) => ({ ...x, label: x.name }))} total={total} count={people} picked={pick} onPick={setPick} />
        {slices.length === 0 ? (
          <p className="pt-2 text-center text-sm text-muted-foreground">{P.noPayYet}</p>
        ) : (
          <div className="mt-3">
            {slices.map((x, i) => (
              <button
                key={x.key}
                type="button"
                onClick={() => setPick(pick === i ? null : i)}
                aria-pressed={pick === i}
                className={`flex min-h-10 w-full items-center justify-between gap-2 border-t border-[#ECE8DE] text-start text-[15px] transition-opacity ${pick !== null && pick !== i ? "opacity-40" : ""}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: x.color }} aria-hidden="true" />
                  <span className="truncate">{x.name}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="text-sm text-muted-foreground">{Math.round((x.amount / total) * 100)}%</span> {formatILS(x.amount)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {weeks.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="mb-2 flex justify-between text-sm">
            <b className="font-medium">{pickedKey === null ? "לפי שבוע" : `לפי שבוע · ${slices[pick ?? 0]?.name ?? ""}`}</b>
            <span className="text-muted-foreground">ממוצע {formatILS(Math.round(avg))}</span>
          </div>
          <div className="flex h-28 items-end gap-2">
            {weeks.map((w) => (
              <div key={w.weekStart} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${formatILS(w.total)}`}>
                <span className="text-[11px] tabular-nums text-muted-foreground">{w.total > 0 ? Math.round(w.total) : ""}</span>
                <div
                  className="w-full rounded-[4px]"
                  style={{ height: `${Math.max(2, (w.total / max) * 72)}px`, background: w.isCurrent ? "#1E2934" : "#C9C4B8" }}
                />
                <span className="text-[11px] text-muted-foreground">{w.isCurrent ? "השבוע" : `${Number(w.weekStart.slice(8))}.${Number(w.weekStart.slice(5, 7))}`}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
