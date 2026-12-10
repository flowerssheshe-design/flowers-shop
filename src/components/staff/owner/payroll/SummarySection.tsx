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

/** A ring of slices (SVG), the total in the middle. Also used by the orders statistics. */
export function Donut({
  slices,
  total,
  count,
  top = "שולם",
  middle,
  bottom,
}: {
  slices: { amount: number; color: string }[];
  total: number;
  count?: number;
  top?: string;
  middle?: string;
  bottom?: string;
}) {
  const r = 70;
  const c = 2 * Math.PI * r;
  let at = 0;
  return (
    <div className="relative mx-auto h-52 w-52">
      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" aria-hidden="true">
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
                strokeWidth="22"
                strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                strokeDashoffset={-at}
              />
            );
            at += len;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xs text-muted-foreground">{top}</span>
        <span className="text-2xl font-medium tabular-nums">{middle ?? formatILS(total)}</span>
        <span className="text-xs text-muted-foreground">{bottom ?? `${count ?? 0} עובדים`}</span>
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
  const people = s.people.filter((p) => p.kind === "employee" && Object.entries(p.byWeek).some(([w, n]) => n > 0 && (from === null || w >= from))).length;
  const weeks = [...s.weeks].reverse();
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
        <Donut slices={slices} total={total} count={people} />
        {slices.length === 0 ? (
          <p className="pt-2 text-center text-sm text-muted-foreground">{P.noPayYet}</p>
        ) : (
          <div className="mt-3">
            {slices.map((x) => (
              <div key={x.key} className="flex min-h-10 items-center justify-between gap-2 border-t border-[#ECE8DE] text-[15px]">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: x.color }} aria-hidden="true" />
                  <span className="truncate">{x.name}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="text-sm text-muted-foreground">{Math.round((x.amount / total) * 100)}%</span> {formatILS(x.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {weeks.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="mb-2 flex justify-between text-sm">
            <b className="font-medium">לפי שבוע</b>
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
