"use client";

// The owner's "זרים › סטטיסטיקה" (owner, 2026-12-20), built like "דוכנים":
// the period slider, three numbers, a ring of what sold (tap a slice to show
// only that bouquet), the sort, and every bouquet with its details.

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Muted, Quiet, Sheet, ils } from "@/components/staff/ui/kit";
import { COLORS, Donut, OTHERS } from "@/components/staff/owner/payroll/SummarySection";
import { PERIODS, PeriodSlider } from "@/components/staff/owner2/StallStatsView";
import { useJson } from "@/components/staff/ops2/OpsWeek";
import { cn } from "@/lib/utils";
import { BOUQUET_SORTS, sortBouquets, type BouquetSort, type BouquetStat, type BouquetStats } from "@/lib/staff/owner/bouquet-stats";

const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
const signed = (n: number) => (n < 0 ? `−${ils(-n)}` : ils(n));

function valueOf(b: BouquetStat, by: BouquetSort): string {
  switch (by) {
    case "qty":
      return String(b.qty);
    case "revenue":
      return ils(b.revenue);
    case "profit":
      return signed(b.profit);
    case "soldPct":
      return b.soldPct === null ? "—" : `${b.soldPct}%`;
  }
}

export function BouquetStatsView({ tabs }: { tabs?: React.ReactNode }) {
  const router = useRouter();
  const [periodKey, setPeriodKey] = React.useState("w4");
  const period = PERIODS.find((p) => p.key === periodKey) ?? PERIODS[4];
  const pick = React.useCallback((k: string) => setPeriodKey(k), []);
  const [by, setBy] = React.useState<BouquetSort>("qty");
  const [open, setOpen] = React.useState<string | null>(null);
  const [slice, setSlice] = React.useState<number | null>(null);
  const stats = useJson<BouquetStats>(`/api/staff/summary/bouquets?${period.query}`);
  const d = stats.data;
  const loadingOther = d !== null && d.asked !== period.asked;
  React.useEffect(() => setSlice(null), [periodKey]);

  // One color per bouquet by how much it sold: the top 4 in the palette, the rest grey ("אחרים").
  const byQty = d ? d.bouquets : [];
  const colorOf = (id: string) => {
    const i = byQty.findIndex((b) => b.product_id === id);
    return i >= 0 && i < 4 ? COLORS[i] : OTHERS;
  };
  const top = byQty.slice(0, 4);
  const rest = byQty.slice(4);
  const slices = [
    ...top.map((b, i) => ({ amount: b.qty, color: COLORS[i], label: b.title })),
    ...(rest.length ? [{ amount: rest.reduce((n, b) => n + b.qty, 0), color: OTHERS, label: `אחרים (${rest.length})` }] : []),
  ];
  // A picked slice shows only that bouquet (or only the others).
  const shown = slice === null ? byQty : slice < top.length ? [top[slice]] : rest;
  const list = sortBouquets(shown, by);
  const max = Math.max(1, ...list.map((b) => Math.abs(Number(b[by] ?? 0))));

  return (
    <>
      <StaffPageHeader title="זרים" onBack={() => router.push("/staff")} />
      {tabs}
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        <PeriodSlider value={periodKey} onChange={pick} />

        {stats.error && <Quiet>{stats.error}</Quiet>}
        {!d && !stats.error && <Quiet>טוען…</Quiet>}

        {d && (
          <div className={cn("flex flex-col gap-2.5 transition-opacity", loadingOther && "opacity-50")}>
            <div className="grid grid-cols-3 gap-2">
              <Box className="px-2.5">
                <Muted className="text-xs">זרים שנמכרו</Muted>
                <b className="text-lg font-medium">{d.totals.qty}</b>
              </Box>
              <Box className="px-2.5">
                <Muted className="text-xs">מכירות</Muted>
                <b className="text-lg font-medium">{ils(d.totals.revenue)}</b>
              </Box>
              <Box className="px-2.5">
                <Muted className="text-xs">נמכר מההזמנה</Muted>
                <b className="text-lg font-medium">{d.totals.soldPct === null ? "—" : `${d.totals.soldPct}%`}</b>
              </Box>
            </div>

            {byQty.length === 0 ? (
              <Quiet>לא נמכרו זרים בתקופה הזו</Quiet>
            ) : (
              <>
                <Box className="flex flex-col gap-3 py-3">
                  <Donut
                    slices={slices}
                    total={d.totals.qty}
                    top="נמכרו"
                    middle={`${d.totals.qty} זרים`}
                    bottom={ils(d.totals.revenue)}
                    picked={slice}
                    onPick={setSlice}
                    format={(n) => `${n} זרים`}
                  />
                  <div className="flex flex-col">
                    {slices.map((x, i) => (
                      <button
                        key={x.label}
                        type="button"
                        onClick={() => setSlice(slice === i ? null : i)}
                        aria-pressed={slice === i}
                        className={cn(
                          "flex min-h-10 items-center justify-between gap-2 border-t border-[#ECE8DE] text-start text-[15px] transition-opacity",
                          slice !== null && slice !== i && "opacity-40",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: x.color }} aria-hidden="true" />
                          <span className="truncate">{x.label}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">
                          <span className="text-sm text-muted-foreground">{Math.round((x.amount / Math.max(1, d.totals.qty)) * 100)}%</span> {x.amount}
                        </span>
                      </button>
                    ))}
                  </div>
                </Box>

                <div className="flex items-center justify-between gap-2 px-1">
                  <SortMenu value={by} onChange={setBy} />
                  {slice !== null && (
                    <button type="button" onClick={() => setSlice(null)} className="min-h-10 text-[13px] underline underline-offset-2">
                      הצג את כל הזרים
                    </button>
                  )}
                </div>

                <Box className="py-1">
                  {list.map((b) => {
                    const isOpen = open === b.product_id || list.length === 1;
                    const width = Math.max(4, Math.round((Math.abs(Number(b[by] ?? 0)) / max) * 100));
                    return (
                      <div key={b.product_id} className="border-b border-black/5 last:border-b-0">
                        <button
                          type="button"
                          onClick={() => setOpen(open === b.product_id ? null : b.product_id)}
                          aria-expanded={isOpen}
                          className="flex w-full flex-col gap-1.5 py-2.5 text-start"
                        >
                          <span className="flex w-full items-center justify-between gap-2">
                            <span className="font-medium">{b.title}</span>
                            <span className="flex items-center gap-2 text-sm">
                              {valueOf(b, by)}
                              <ChevronDown aria-hidden="true" className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                            </span>
                          </span>
                          <span className="h-1.5 w-full rounded-full bg-black/5">
                            <span className="block h-1.5 rounded-full" style={{ width: `${width}%`, backgroundColor: colorOf(b.product_id) }} />
                          </span>
                        </button>
                        {isOpen && <BouquetMore b={b} fridays={d.fridays} color={colorOf(b.product_id)} />}
                      </div>
                    );
                  })}
                </Box>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function SortMenu({ value, onChange }: { value: BouquetSort; onChange: (v: BouquetSort) => void }) {
  return (
    <label className="relative inline-flex min-h-10 items-center gap-1 text-[13px]">
      <span className="sr-only">מיון</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as BouquetSort)}
        className="appearance-none bg-transparent pe-5 font-medium focus:outline-none"
      >
        {BOUQUET_SORTS.map((s) => (
          <option key={s.key} value={s.key}>
            {s.label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-0 size-4 text-muted-foreground" />
    </label>
  );
}

function BouquetMore({ b, fridays, color }: { b: BouquetStat; fridays: string[]; color: string }) {
  const [picked, setPicked] = React.useState<number | null>(null);
  const [stallsOpen, setStallsOpen] = React.useState(false);
  const peak = Math.max(1, ...b.trend);
  const facts: [string, string][] = [
    ["מכירות", ils(b.revenue)],
    ["רווח", signed(b.profit)],
    ["דוכנים · אתר", `${b.stalls} · ${b.website}`],
    ["נמכר מההזמנה", b.soldPct === null ? "—" : `${b.soldPct}% (${b.qty}/${b.came})`],
    ["ממוצע לשישי", b.perFriday === null ? "—" : String(b.perFriday)],
  ];
  const labeled = b.trend.length <= 8;
  return (
    <div className="pb-3 text-sm">
      <div className="grid grid-cols-2 gap-x-4">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 border-t border-black/5 py-1.5">
            <span className="text-muted-foreground">{k}</span>
            <b className="truncate font-medium">{v}</b>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setStallsOpen(true)}
          disabled={b.byStall.length === 0}
          className="flex min-h-9 items-center justify-between gap-2 border-t border-black/5 py-1.5 text-start"
        >
          <span className="text-muted-foreground">דוכן מוביל</span>
          <span className="flex min-w-0 items-center gap-1.5">
            <b className="truncate font-medium">{b.topStall ? `${b.topStall.name} (${b.topStall.qty})` : "—"}</b>
            {b.byStall.length > 0 && <span className="shrink-0 text-xs text-muted-foreground underline underline-offset-2">כל הדוכנים</span>}
          </span>
        </button>
      </div>
      <Sheet open={stallsOpen} onClose={() => setStallsOpen(false)} title={`${b.title} · לפי דוכן`} centered>
        <StallSplit list={b.byStall} />
      </Sheet>
      {b.trend.length > 1 && (
        <div className="mt-2">
          {!labeled && picked !== null && (
            <div className="mb-1 text-xs font-medium">
              {dm(fridays[picked] ?? "")} · {b.trend[picked]}
            </div>
          )}
          <div className={cn("flex items-end gap-1", labeled ? "h-24" : "h-16")}>
            {b.trend.map((v, i) => (
              <button
                key={fridays[i] ?? i}
                type="button"
                onClick={() => setPicked(picked === i ? null : i)}
                aria-label={`${dm(fridays[i] ?? "")}: ${v}`}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5"
              >
                {labeled && <span className="text-[11px] font-medium tabular-nums">{v > 0 ? v : "—"}</span>}
                <span
                  className="w-full rounded-t-sm transition-opacity"
                  style={{
                    height: `${Math.max(3, Math.round((v / peak) * (labeled ? 65 : 100)))}%`,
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
    </div>
  );
}

/** How many of one bouquet each stall sold: a ring (tap to show one) and the list. */
function StallSplit({ list }: { list: BouquetStat["byStall"] }) {
  const [pick, setPick] = React.useState<number | null>(null);
  const qty = list.reduce((n, x) => n + x.qty, 0);
  const slices = list.map((x, i) => ({ amount: x.qty, color: i < COLORS.length ? COLORS[i] : OTHERS, label: x.name }));
  const rows = pick === null ? list.map((x, i) => ({ ...x, i })) : [{ ...list[pick], i: pick }];
  return (
    <div>
      <Donut slices={slices} total={qty} top="בדוכנים" middle={`${qty} זרים`} bottom="" picked={pick} onPick={setPick} format={(n) => `${n} זרים`} />
      <div className="mt-3">
        {rows.map((x) => (
          <button
            key={x.name}
            type="button"
            onClick={() => setPick(pick === x.i ? null : x.i)}
            className="flex min-h-10 w-full items-center justify-between gap-2 border-t border-[#ECE8DE] text-start text-[15px]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: slices[x.i].color }} aria-hidden="true" />
              <span className="truncate">{x.name}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              <span className="text-sm text-muted-foreground">{qty > 0 ? Math.round((x.qty / qty) * 100) : 0}%</span> {x.qty}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
