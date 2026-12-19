"use client";

// The owner's "דוכנים" (docs/stock-plan.md §5.8, owner 2026-12-10): general,
// interesting numbers on every stall over time. A "smart filter" on top:
// the period, and what to sort by. Tap a stall for its details.

import * as React from "react";
import { useRouter } from "next/navigation";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { ChevronDown } from "lucide-react";
import { Box, Muted, Quiet, Sheet, ils } from "@/components/staff/ui/kit";
import { COLORS, Donut, OTHERS } from "@/components/staff/owner/payroll/SummarySection";
import { useJson } from "@/components/staff/ops2/OpsWeek";
import { cn } from "@/lib/utils";
import { STALL_SORTS, sortStalls, type StallSort, type StallStat, type StallStats } from "@/lib/staff/owner/stall-stats";

/**
 * The periods (owner, 2026-12-20): one Friday (this week's, last, two or three
 * back), or a range up to the last Friday that happened.
 */
export type Period = { key: string; label: string; query: string; asked: number };
export const PERIODS: Period[] = [
  { key: "b0", label: "השבוע", query: "back=0", asked: -1 },
  { key: "b1", label: "שישי שעבר", query: "back=1", asked: -2 },
  { key: "b2", label: "לפני שבועיים", query: "back=2", asked: -3 },
  { key: "b3", label: "לפני 3 שבועות", query: "back=3", asked: -4 },
  { key: "w4", label: "חודש אחרון", query: "weeks=4", asked: 4 },
  { key: "w6", label: "6 שבועות", query: "weeks=6", asked: 6 },
  { key: "w8", label: "חודשיים", query: "weeks=8", asked: 8 },
  { key: "w13", label: "3 חודשים", query: "weeks=13", asked: 13 },
  { key: "w17", label: "4 חודשים", query: "weeks=17", asked: 17 },
  { key: "w26", label: "חצי שנה", query: "weeks=26", asked: 26 },
];

/** The number a sort shows next to each stall. */
function valueOf(s: StallStat, by: StallSort): string {
  switch (by) {
    case "revenue":
      return ils(s.revenue);
    case "profit":
      return s.profit < 0 ? `−${ils(-s.profit)}` : ils(s.profit);
    case "soldPct":
      return s.soldPct === null ? "—" : `${s.soldPct}%`;
    case "wins":
      return `${s.wins} פעמים ראשון`;
  }
}

/**
 * The period as a slider (owner, 2026-12-10/20): from this week's Friday, one
 * Friday back at a time, then longer and longer ranges up to half a year. The
 * page loads once the finger stops.
 */
export function PeriodSlider({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const index = Math.max(0, PERIODS.findIndex((p) => p.key === value));
  const [draft, setDraft] = React.useState(index);
  React.useEffect(() => setDraft(index), [index]);
  React.useEffect(() => {
    if (draft === index) return;
    const t = setTimeout(() => onChange(PERIODS[draft].key), 350);
    return () => clearTimeout(t);
  }, [draft, index, onChange]);
  return (
    <div className="flex flex-col gap-1 px-1">
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium">{PERIODS[draft].label}</span>
        <span className="text-muted-foreground">{PERIODS[PERIODS.length - 1].label}</span>
      </div>
      <input
        type="range"
        min={0}
        max={PERIODS.length - 1}
        step={1}
        value={draft}
        onChange={(e) => setDraft(Number(e.target.value))}
        aria-label="תקופה"
        aria-valuetext={PERIODS[draft].label}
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
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-0.5 size-3.5" />
    </label>
  );
}

export function StallStatsView({ tabs }: { tabs?: React.ReactNode }) {
  const router = useRouter();
  const [periodKey, setPeriodKey] = React.useState("w4");
  const period = PERIODS.find((p) => p.key === periodKey) ?? PERIODS[4];
  // The slider's stops change the period; stable so the slider's timer is not reset on each render.
  const pick = React.useCallback((k: string) => setPeriodKey(k), []);
  const [by, setBy] = React.useState<StallSort>("revenue");
  const [open, setOpen] = React.useState<string | null>(null);
  const stats = useJson<StallStats>(`/api/staff/summary/stalls?${period.query}`);
  const d = stats.data;
  // Faded only while the newly picked period is loading.
  const loadingOther = d !== null && d.asked !== period.asked;
  // One color per stall from the money summary's palette, kept when the sort changes.
  const colorOf = (id: string) => COLORS[Math.max(0, d?.stalls.findIndex((x) => x.stall_id === id) ?? 0) % COLORS.length];
  const list = d ? sortStalls(d.stalls, by) : [];
  const max = Math.max(1, ...list.map((s) => Math.abs(Number(s[by] ?? 0))));
  const leader = d && d.stalls.length > 1 ? [...d.stalls].sort((a, b) => b.wins - a.wins)[0] : null;

  return (
    <>
      <StaffPageHeader title="דוכנים" onBack={() => router.push("/staff")} />
      {tabs}
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        <PeriodSlider value={periodKey} onChange={pick} />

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
              <SortMenu value={by} onChange={setBy} />
              <Muted className="min-w-0 truncate text-[13px]">
                {leader && leader.wins > 0 && d.weeks > 1 ? `${leader.name} הוביל ${leader.wins} מתוך ${d.weeks} שישי` : ""}
              </Muted>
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
                            <ChevronDown aria-hidden="true" className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                          </span>
                        </span>
                        <span className="h-1.5 w-full rounded-full bg-black/5">
                          <span className="block h-1.5 rounded-full" style={{ width: `${width}%`, backgroundColor: colorOf(s.stall_id) }} />
                        </span>
                      </button>
                      {isOpen && <StallMore s={s} fridays={d.fridays} color={colorOf(s.stall_id)} />}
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

/** "שישי 12.12" → "12.12" */
const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

function StallMore({ s, fridays, color }: { s: StallStat; fridays: string[]; color: string }) {
  const [table, setTable] = React.useState(false);
  const [picked, setPicked] = React.useState<number | null>(null);
  const peak = Math.max(1, ...s.trend);
  const facts: [string, string][] = [
    ["מכירות", ils(s.revenue)],
    ["זרים שנמכרו", String(s.bouquets)],
    ["ממוצע לשישי", s.perFriday === null ? "—" : ils(s.perFriday)],
    ["% נמכר מהמלאי", s.soldPct === null ? "—" : `${s.soldPct}%`],
    ["עלות זרים", ils(s.cost)],
    ["שכר מוכרים", ils(s.pay)],
    ["רווח", s.profit < 0 ? `−${ils(-s.profit)}` : ils(s.profit)],
    ["שעת השיא", s.peakHour ?? "—"],
    ["עבד", `${s.fridays} שישי`],
  ];
  // Few Fridays: each bar shows its amount and date. Many: tap a bar to see them.
  const labeled = s.trend.length <= 8;
  return (
    <div className="pb-3 text-sm">
      <div className="grid grid-cols-2 gap-x-4">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 border-t border-black/5 py-1.5">
            <span className="text-muted-foreground">{k}</span>
            <b className="font-medium">{v}</b>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setTable(true)}
          disabled={s.bouquetList.length === 0}
          className="col-span-2 flex min-h-10 items-center justify-between gap-2 border-t border-black/5 py-1.5 text-start"
        >
          <span className="text-muted-foreground">הזר המוביל</span>
          <span className="flex min-w-0 items-center gap-1.5">
            <b className="truncate font-medium">{s.topBouquet ? `${s.topBouquet.title} (${s.topBouquet.qty})` : "—"}</b>
            {s.bouquetList.length > 0 && <span className="shrink-0 text-xs text-muted-foreground underline underline-offset-2">כל הזרים</span>}
          </span>
        </button>
      </div>
      {s.trend.length > 1 && (
        <div className="mt-2">
          <div className="mb-1 flex justify-between text-xs text-muted-foreground">
            <span>מכירות לפי שישי</span>
            {!labeled && picked !== null && (
              <span className="font-medium text-foreground">
                {dm(fridays[picked] ?? "")} · {ils(s.trend[picked])}
              </span>
            )}
          </div>
          <div className={cn("flex items-end gap-1", labeled ? "h-28" : "h-16")}>
            {s.trend.map((v, i) => (
              <button
                key={fridays[i] ?? i}
                type="button"
                onClick={() => setPicked(picked === i ? null : i)}
                aria-label={`${dm(fridays[i] ?? "")}: ${ils(v)}`}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5"
              >
                {labeled && <span className="text-[11px] font-medium tabular-nums">{v > 0 ? ils(v) : "—"}</span>}
                <span
                  className="w-full rounded-t-sm transition-opacity"
                  style={{
                    height: `${Math.max(3, Math.round((v / peak) * (labeled ? 70 : 100)))}%`,
                    backgroundColor: color,
                    opacity: picked === null || picked === i ? 0.85 : 0.35,
                  }}
                />
                {labeled && <span className="text-[11px] tabular-nums text-muted-foreground">{dm(fridays[i] ?? "")}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      <Sheet open={table} onClose={() => setTable(false)} title={`זרים · ${s.name}`} centered>
        <BouquetPie list={s.bouquetList} />
      </Sheet>
    </div>
  );
}

/**
 * Which bouquets a stall sold (owner, 2026-12-20): a ring like the pay summary,
 * the 4 most sold and "אחרים", then every bouquet with its share and money.
 */
function BouquetPie({ list }: { list: StallStat["bouquetList"] }) {
  const qty = list.reduce((n, b) => n + b.qty, 0);
  const money = list.reduce((n, b) => n + b.revenue, 0);
  const top = list.slice(0, 4);
  const rest = list.slice(4);
  const slices = [
    ...top.map((b, i) => ({ key: b.title, name: b.title, qty: b.qty, revenue: b.revenue, color: COLORS[i % COLORS.length] })),
    ...(rest.length
      ? [{ key: "others", name: `אחרים (${rest.length})`, qty: rest.reduce((n, b) => n + b.qty, 0), revenue: rest.reduce((n, b) => n + b.revenue, 0), color: OTHERS }]
      : []),
  ];
  // A picked slice (owner, 2026-12-20) shows only that bouquet; "אחרים" lists each of the rest.
  const [pick, setPick] = React.useState<number | null>(null);
  const rows =
    pick === null
      ? slices
      : slices[pick]?.key === "others"
        ? rest.map((b) => ({ key: b.title, name: b.title, qty: b.qty, revenue: b.revenue, color: OTHERS }))
        : slices.filter((_, i) => i === pick);
  return (
    <div>
      <Donut
        slices={slices.map((x) => ({ amount: x.qty, color: x.color, label: x.name }))}
        total={qty}
        top="נמכרו"
        middle={`${qty} זרים`}
        bottom={ils(money)}
        format={(n) => `${n} זרים`}
        picked={pick}
        onPick={setPick}
      />
      <div className="mt-3">
        {pick !== null && (
          <button type="button" onClick={() => setPick(null)} className="mb-1 min-h-9 text-[13px] underline underline-offset-2">
            הצג את כל הזרים
          </button>
        )}
        {rows.map((x) => (
          <div key={x.key} className="flex min-h-10 items-center justify-between gap-2 border-t border-[#ECE8DE] text-[15px]">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: x.color }} aria-hidden="true" />
              <span className="truncate">{x.name}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              <span className="text-sm text-muted-foreground">{qty > 0 ? Math.round((x.qty / qty) * 100) : 0}% · {x.qty}</span> {ils(x.revenue)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
