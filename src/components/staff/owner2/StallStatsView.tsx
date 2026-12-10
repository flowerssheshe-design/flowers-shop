"use client";

// The owner's "דוכנים" (docs/stock-plan.md §5.8, owner 2026-12-10): general,
// interesting numbers on every stall over time. A "smart filter" on top:
// the period, and what to sort by. Tap a stall for its details.

import * as React from "react";
import { useRouter } from "next/navigation";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Muted, Quiet, ils } from "@/components/staff/ui/kit";
import { useJson } from "@/components/staff/ops2/OpsWeek";
import { cn } from "@/lib/utils";
import { STALL_SORTS, sortStalls, type StallSort, type StallStat, type StallStats } from "@/lib/staff/owner/stall-stats";

/** How far back the slider goes, in Fridays. */
const MAX_WEEKS = 26;

function periodLabel(weeks: number): string {
  if (weeks === 1) return "שישי אחרון";
  if (weeks === 4) return "חודש אחרון";
  if (weeks === 13) return "3 חודשים";
  if (weeks === 26) return "חצי שנה";
  return `${weeks} שישי אחרונים`;
}

/** The number a sort shows next to each stall. */
function valueOf(s: StallStat, by: StallSort): string {
  switch (by) {
    case "revenue":
      return ils(s.revenue);
    case "profit":
      return s.profit < 0 ? `−${ils(-s.profit)}` : ils(s.profit);
    case "perHour":
      return s.perHour === null ? "—" : `${ils(s.perHour)} לשעה`;
    case "soldPct":
      return s.soldPct === null ? "—" : `${s.soldPct}%`;
    case "wins":
      return `${s.wins} פעמים ראשון`;
  }
}

/**
 * The period as a slider (owner, 2026-12-10): drag from the last Friday back
 * to half a year. The page loads once the finger stops.
 */
function PeriodSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  React.useEffect(() => {
    if (draft === value) return;
    const t = setTimeout(() => onChange(draft), 350);
    return () => clearTimeout(t);
  }, [draft, value, onChange]);
  return (
    <div className="flex flex-col gap-1 px-1">
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium">{periodLabel(draft)}</span>
        <span className="text-muted-foreground">חצי שנה</span>
      </div>
      <input
        type="range"
        min={1}
        max={MAX_WEEKS}
        step={1}
        value={draft}
        onChange={(e) => setDraft(Number(e.target.value))}
        aria-label="תקופה"
        aria-valuetext={periodLabel(draft)}
        className="h-9 w-full cursor-pointer accent-[#1E2934]"
      />
    </div>
  );
}

/** The sort, as a small text menu ("כסף ⌄"). */
function SortMenu({ value, onChange }: { value: StallSort; onChange: (v: StallSort) => void }) {
  return (
    <label className="relative flex shrink-0 items-center text-[13px] text-muted-foreground">
      <span className="sr-only">מיון לפי</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as StallSort)}
        className="min-h-9 appearance-none rounded-md bg-transparent pe-5 ps-1 font-medium text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-black/20"
      >
        {(Object.keys(STALL_SORTS) as StallSort[]).map((k) => (
          <option key={k} value={k}>
            {STALL_SORTS[k]}
          </option>
        ))}
      </select>
      <span aria-hidden="true" className="pointer-events-none absolute end-1">⌄</span>
    </label>
  );
}

export function StallStatsView({ tabs }: { tabs?: React.ReactNode }) {
  const router = useRouter();
  const [weeks, setWeeks] = React.useState<number>(4);
  const [by, setBy] = React.useState<StallSort>("revenue");
  const [open, setOpen] = React.useState<string | null>(null);
  const stats = useJson<StallStats>(`/api/staff/summary/stalls?weeks=${weeks}`);
  const d = stats.data;
  // Faded only while the newly picked period is loading.
  const loadingOther = d !== null && d.asked !== weeks;
  const list = d ? sortStalls(d.stalls, by) : [];
  const max = Math.max(1, ...list.map((s) => Math.abs(Number(s[by] ?? 0))));
  const leader = d && d.stalls.length > 1 ? [...d.stalls].sort((a, b) => b.wins - a.wins)[0] : null;

  return (
    <>
      <StaffPageHeader title="דוכנים" onBack={() => router.push("/staff")} />
      {tabs}
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        <PeriodSlider value={weeks} onChange={setWeeks} />

        {stats.error && <Quiet>{stats.error}</Quiet>}
        {!d && !stats.error && <Quiet>טוען…</Quiet>}

        {d && (
          <div className={cn("flex flex-col gap-2.5 transition-opacity", loadingOther && "opacity-50")}>
            <div className="grid grid-cols-3 gap-2">
              <Box className="px-2.5">
                <Muted className="text-xs">מכירות בדוכנים</Muted>
                <b className="text-lg font-medium">{ils(d.totals.revenue)}</b>
              </Box>
              <Box className="px-2.5">
                <Muted className="text-xs">רווח</Muted>
                <b className={cn("text-lg font-medium", d.totals.profit < 0 && "text-[#A32D2D]")}>
                  {d.totals.profit < 0 ? `−${ils(-d.totals.profit)}` : ils(d.totals.profit)}
                </b>
              </Box>
              <Box className="px-2.5">
                <Muted className="text-xs">זרים</Muted>
                <b className="text-lg font-medium">{d.totals.bouquets}</b>
              </Box>
            </div>
            <div className="flex items-center justify-between gap-2 px-1">
              <Muted className="min-w-0 truncate text-[13px]">
                {leader && leader.wins > 0 && d.weeks > 1 ? `${leader.name} הוביל ${leader.wins} מתוך ${d.weeks} שישי` : ""}
              </Muted>
              <SortMenu value={by} onChange={setBy} />
            </div>

            {list.length === 0 ? (
              <Quiet>אין מכירות בדוכנים בתקופה הזו</Quiet>
            ) : (
              <Box className="py-1">
                {list.map((s, i) => {
                  const isOpen = open === s.stall_id;
                  const width = Math.max(4, Math.round((Math.abs(Number(s[by] ?? 0)) / max) * 100));
                  return (
                    <div key={s.stall_id} className="border-b border-black/5 last:border-b-0">
                      <button
                        type="button"
                        onClick={() => setOpen(isOpen ? null : s.stall_id)}
                        aria-expanded={isOpen}
                        className="flex w-full flex-col gap-1.5 py-2.5 text-start"
                      >
                        <span className="flex w-full items-center justify-between gap-2">
                          <span className="font-medium">
                            {i === 0 && list.length > 1 ? "🏆 " : ""}
                            {s.name}
                          </span>
                          <span className="flex items-center gap-2 text-sm">
                            {valueOf(s, by)}
                            <span aria-hidden="true" className={cn("text-muted-foreground transition-transform", isOpen && "rotate-180")}>
                              ⌄
                            </span>
                          </span>
                        </span>
                        <span className="h-1.5 w-full rounded-full bg-black/5">
                          <span className="block h-1.5 rounded-full bg-[#1D9E75]" style={{ width: `${width}%` }} />
                        </span>
                      </button>
                      {isOpen && <StallMore s={s} fridays={d.fridays} />}
                    </div>
                  );
                })}
              </Box>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function StallMore({ s, fridays }: { s: StallStat; fridays: string[] }) {
  const peak = Math.max(1, ...s.trend);
  const facts: [string, string][] = [
    ["מכירות", ils(s.revenue)],
    ["זרים שנמכרו", String(s.bouquets)],
    ["ממוצע לשישי", s.perFriday === null ? "—" : ils(s.perFriday)],
    ["לשעת עבודה", s.perHour === null ? "—" : ils(s.perHour)],
    ["% נמכר מהמלאי", s.soldPct === null ? "—" : `${s.soldPct}%`],
    ["עלות זרים", ils(s.cost)],
    ["שכר מוכרים", ils(s.pay)],
    ["רווח", s.profit < 0 ? `−${ils(-s.profit)}` : ils(s.profit)],
    ["הזר המוביל", s.topBouquet ? `${s.topBouquet.title} (${s.topBouquet.qty})` : "—"],
    ["שעת השיא", s.peakHour ?? "—"],
    ["עבד", `${s.fridays} שישי`],
  ];
  return (
    <div className="pb-3 text-sm">
      <div className="grid grid-cols-2 gap-x-4">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 border-t border-black/5 py-1.5">
            <span className="text-muted-foreground">{k}</span>
            <b className="font-medium">{v}</b>
          </div>
        ))}
      </div>
      {s.trend.length > 1 && (
        <div className="mt-2">
          <Muted className="mb-1 text-xs">מכירות לפי שישי</Muted>
          <div className="flex h-12 items-end gap-0.5" dir="ltr">
            {s.trend.map((v, i) => (
              <span
                key={fridays[i] ?? i}
                title={`${fridays[i] ?? ""} · ${ils(v)}`}
                className="flex-1 rounded-t-sm bg-[#1D9E75]/70"
                style={{ height: `${Math.max(2, Math.round((v / peak) * 100))}%` }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
