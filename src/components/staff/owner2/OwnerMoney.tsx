"use client";

// The owner's "כסף" (owner 2026-12-20, like the "דוכנים" page): a period
// slider (one Friday, or a range), the net profit, a ring for income
// (stalls · website) and one for expenses (supplier · pay · other), how it was
// paid, and for a range a bar per Friday. "הספק" (owners only, moved here from
// the supplier page on 2026-12-09): one week's price per bouquet, cost, paid.

import * as React from "react";
import Link from "next/link";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Fold, Line, Muted, Quiet, ils } from "@/components/staff/ui/kit";
import { useToast } from "@/components/ui/toaster";
import { opsFetch } from "@/lib/staff/ops/client";
import { T } from "@/lib/staff/labels";
import { useJson } from "@/components/staff/ops2/OpsWeek";
import { COLORS, Donut } from "@/components/staff/owner/payroll/SummarySection";
import { PERIODS, PeriodSlider } from "@/components/staff/owner2/StallStatsView";
import { cn } from "@/lib/utils";

type Finance = {
  revenue: { website: number; stalls: number; total: number };
  supplierCost: number;
  expenses: { total: number };
  payroll: number;
  netProfit: number;
};
type MoneyWeek = { weekStart: string; isCurrent: boolean; finance: Finance };
type Paid = { bit: number; paybox: number; cash: number; other: number; pending: { count: number; amount: number } };
type MoneyData = { current: MoneyWeek | null; recent: MoneyWeek[]; payments: { week: Paid; byWeek?: Record<string, Paid> } };
const short = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
};
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const friday = (weekStart: string) => addDays(weekStart, 5);
const signed = (n: number) => (n < 0 ? `−${ils(-n)}` : ils(n));

type Sum = { income: number; stalls: number; website: number; supplier: number; pay: number; other: number; net: number };
function sumWeeks(weeks: MoneyWeek[]): Sum {
  const t: Sum = { income: 0, stalls: 0, website: 0, supplier: 0, pay: 0, other: 0, net: 0 };
  for (const w of weeks) {
    const f = w.finance;
    t.income += f.revenue.total;
    t.stalls += f.revenue.stalls;
    t.website += f.revenue.website;
    t.supplier += f.supplierCost;
    t.pay += f.payroll;
    t.other += f.expenses.total;
    t.net += f.netProfit;
  }
  return t;
}
function sumPaid(list: (Paid | undefined)[]): Paid | null {
  const got = list.filter((p): p is Paid => Boolean(p));
  if (got.length === 0) return null;
  return got.reduce<Paid>(
    (a, p) => ({
      bit: a.bit + p.bit,
      paybox: a.paybox + p.paybox,
      cash: a.cash + p.cash,
      other: a.other + p.other,
      pending: { count: a.pending.count + p.pending.count, amount: a.pending.amount + p.pending.amount },
    }),
    { bit: 0, paybox: 0, cash: 0, other: 0, pending: { count: 0, amount: 0 } },
  );
}

export function OwnerMoney({ tabs }: { tabs?: React.ReactNode }) {
  const money = useJson<MoneyData>("/api/staff/money?weeks=26");
  const [periodKey, setPeriodKey] = React.useState("b0");
  const pick = React.useCallback((k: string) => setPeriodKey(k), []);
  const period = PERIODS.find((p) => p.key === periodKey) ?? PERIODS[0];

  const data = money.data;
  const all = data?.recent ?? [];
  const current = data?.current?.weekStart ?? all[0]?.weekStart ?? null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });

  // One Friday: that week. A range: the last N Fridays that happened.
  let chosen: MoneyWeek[] = [];
  let single: string | null = null;
  if (current) {
    if (period.asked < 0) {
      single = addDays(current, -7 * (-1 - period.asked));
      chosen = all.filter((w) => w.weekStart === single);
    } else {
      const end = friday(current) <= today ? current : addDays(current, -7);
      const from = addDays(end, -7 * (period.asked - 1));
      chosen = all.filter((w) => w.weekStart >= from && w.weekStart <= end);
    }
  }
  const t = sumWeeks(chosen);
  const out = t.supplier + t.pay + t.other;
  const paid = data
    ? sumPaid(chosen.map((w) => data.payments.byWeek?.[w.weekStart] ?? (w.isCurrent ? data.payments.week : undefined)))
    : null;
  const notYet = single !== null && friday(single) > today;

  return (
    <>
      <StaffPageHeader title="כסף" />
      {tabs}
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        <PeriodSlider value={periodKey} onChange={pick} />
      {money.error && <Quiet>{money.error}</Quiet>}
      {!data && !money.error && <Quiet>טוען…</Quiet>}
      {data && chosen.length === 0 && <Quiet>אין נתונים לתקופה הזאת</Quiet>}
      {data && chosen.length > 0 && (
        <>
          <Box className="text-center">
            <Muted>רווח נקי</Muted>
            <div className={cn("text-3xl font-medium tabular-nums", t.net < 0 ? "text-[#7A3A2A]" : "text-[#2D5A3A]")}>{signed(t.net)}</div>
            <Muted>
              הכנסות {ils(t.income)} · הוצאות {ils(out)}
            </Muted>
            {notYet && <Muted className="mt-1 block text-xs">השישי עוד לא היה, אז ההוצאות צפויות והמכירות עוד לא נכנסו</Muted>}
          </Box>
          <div className="grid grid-cols-2 gap-2.5">
            <Ring
              title="הכנסות"
              total={t.income}
              rows={[
                ["דוכנים", t.stalls, COLORS[0]],
                ["אתר", t.website, COLORS[3]],
              ]}
            />
            <Ring
              title="הוצאות"
              total={out}
              rows={[
                ["ספק", t.supplier, COLORS[2]],
                ["שכר", t.pay, COLORS[1]],
                ["אחר", t.other, COLORS[4]],
              ]}
            />
          </div>
          <WeekPaid paid={paid} />
          {chosen.length > 1 && <NetBars weeks={[...chosen].sort((a, b) => a.weekStart.localeCompare(b.weekStart))} />}
          {single && <SupplierCosts key={single} week={single} />}
          <Link href="/staff/money?full=1" className="mt-1 min-h-11 py-2 text-center text-sm underline underline-offset-2">
            כל הפירוט: חודש, מתחילת הדרך, הנמכרים ביותר
          </Link>
        </>
      )}
      </div>
    </>
  );
}

/** A small ring with its legend underneath (income or expenses). */
function Ring({ title, total, rows }: { title: string; total: number; rows: [string, number, string][] }) {
  const [pick, setPick] = React.useState<number | null>(null);
  return (
    <Box className="flex flex-col gap-2 px-3 py-3">
      <Donut
        small
        slices={rows.map(([label, amount, color]) => ({ amount, color, label }))}
        total={total}
        top={title}
        bottom=""
        picked={pick}
        onPick={setPick}
      />
      <div className="flex flex-col gap-1 text-[13px]">
        {rows.map(([label, n, color], i) => (
          <button
            key={label}
            type="button"
            onClick={() => setPick(pick === i ? null : i)}
            aria-pressed={pick === i}
            className={cn("flex min-h-7 items-center justify-between gap-2 text-start transition-opacity", pick !== null && pick !== i && "opacity-40")}
          >
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} aria-hidden="true" />
              {label}
            </span>
            <span className="tabular-nums">{ils(n)}</span>
          </button>
        ))}
      </div>
    </Box>
  );
}

/** The net profit of each Friday in a range; a loss hangs below the line. */
function NetBars({ weeks }: { weeks: MoneyWeek[] }) {
  const [picked, setPicked] = React.useState<number | null>(null);
  const nets = weeks.map((w) => w.finance.netProfit);
  const peak = Math.max(1, ...nets.map(Math.abs));
  const labeled = weeks.length <= 8;
  const shown = picked === null ? null : weeks[picked];
  return (
    <Box className="py-3">
      {!labeled && shown && (
        <div className="mb-1 text-xs font-medium">
          {short(friday(shown.weekStart))} · {signed(shown.finance.netProfit)}
        </div>
      )}
      <div className={cn("flex items-end gap-1", labeled ? "h-32" : "h-20")}>
        {weeks.map((w, i) => {
          const v = nets[i];
          return (
            <button
              key={w.weekStart}
              type="button"
              onClick={() => setPicked(picked === i ? null : i)}
              aria-label={`${short(friday(w.weekStart))}: ${signed(v)}`}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5"
            >
              {labeled && <span className="text-[11px] font-medium tabular-nums">{signed(v)}</span>}
              <span
                className="w-full rounded-t-sm transition-opacity"
                style={{
                  height: `${Math.max(3, Math.round((Math.abs(v) / peak) * (labeled ? 65 : 100)))}%`,
                  backgroundColor: v < 0 ? COLORS[2] : COLORS[1],
                  opacity: picked === null || picked === i ? 0.85 : 0.35,
                }}
              />
              {labeled && <span className="text-[11px] tabular-nums text-muted-foreground">{short(friday(w.weekStart))}</span>}
            </button>
          );
        })}
      </div>
    </Box>
  );
}

/** How the income was paid, as one split bar (cash · Bit · PayBox · other). */
function WeekPaid({ paid }: { paid: Paid | null }) {
  if (!paid) return null;
  const rows: [string, number, string][] = [
    ["מזומן", paid.cash, COLORS[0]],
    ["ביט", paid.bit, COLORS[3]],
    ["פייבוקס", paid.paybox, COLORS[4]],
  ];
  if (paid.other > 0) rows.push(["אחר", paid.other, COLORS[2]]);
  const total = rows.reduce((a, [, n]) => a + n, 0);
  return (
    <Box className="flex flex-col gap-2 py-3">
      {total > 0 && (
        <div className="flex h-2.5 overflow-hidden rounded-full bg-[#ECE8DE]">
          {rows.map(([label, n, color]) =>
            n > 0 ? <span key={label} style={{ width: `${(n / total) * 100}%`, backgroundColor: color }} /> : null,
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-[13px]">
        {rows.map(([label, n, color]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden="true" />
            {label} <span className="tabular-nums">{ils(n)}</span>
          </span>
        ))}
      </div>
      {paid.pending.count > 0 && (
        <Muted className="text-xs">
          מחכים לתשלום ({paid.pending.count}) · {ils(paid.pending.amount)}
        </Muted>
      )}
    </Box>
  );
}

type CostLine = { product_id: string; title: string; ordered: number; received: number | null; unit_cost: number | null };
type CostWeek = { weekStart: string; paid: number | null; ready061: boolean; lines: CostLine[] };

/** The week's supplier money: price per bouquet (× what came, or what was ordered), cost, paid. */
function SupplierCosts({ week }: { week: string }) {
  const { toast } = useToast();
  const [w, setW] = React.useState<CostWeek | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [cost, setCost] = React.useState<Record<string, string>>({});
  const [paid, setPaid] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const d = await opsFetch<CostWeek>(`/api/staff/supplier/weeks?week=${week}`);
      setW(d);
      setCost(Object.fromEntries(d.lines.map((l) => [l.product_id, l.unit_cost === null ? "" : String(l.unit_cost)])));
      setPaid(d.paid === null ? "" : String(d.paid));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : T.loadError);
    }
  }, [week]);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (error) return <Quiet>{error}</Quiet>;
  if (!w) return null;
  const lines = w.lines.filter((l) => (l.received ?? l.ordered) > 0);
  if (lines.length === 0 && w.paid === null) return null;

  const qty = (l: CostLine) => l.received ?? l.ordered;
  const lineCost = (l: CostLine) => qty(l) * (Number(cost[l.product_id]) || 0);
  const total = lines.reduce((a, l) => a + lineCost(l), 0);
  const changed = lines.filter((l) => (cost[l.product_id] ?? "") !== (l.unit_cost === null ? "" : String(l.unit_cost)));
  const paidNum = paid.trim() === "" ? null : Number(paid);
  const dirty = changed.length > 0 || (w.ready061 && paidNum !== w.paid);

  async function save() {
    if (!w) return;
    setBusy(true);
    try {
      await opsFetch("/api/staff/supplier/weeks", {
        method: "PATCH",
        body: {
          week: w.weekStart,
          lines: changed.map((l) => ({ product_id: l.product_id, unit_cost: cost[l.product_id] === "" ? null : Number(cost[l.product_id]) })),
          ...(w.ready061 && paidNum !== w.paid ? { paid: paidNum } : {}),
        },
      });
      toast({ title: "נשמר", variant: "success" });
      await load();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Fold
      title="הספק"
      summary={`עלות ${ils(total)}${paid.trim() !== "" ? ` · שולם ${ils(Number(paid) || 0)}` : ""}`}
      
    >
      <div className="flex flex-col gap-2.5">
      <Box>
        <div className="grid grid-cols-[1fr_3rem_5rem_4.5rem] items-center gap-x-2 gap-y-2 text-[15px]">
          <span />
          <Muted className="text-center">זרים</Muted>
          <Muted className="text-center">מחיר לזר</Muted>
          <Muted className="text-center">עלות</Muted>
          {lines.map((l) => (
            <React.Fragment key={l.product_id}>
              <div className="truncate">{l.title}</div>
              <div className="text-center tabular-nums">{qty(l)}</div>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                value={cost[l.product_id] ?? ""}
                onChange={(e) => setCost((x) => ({ ...x, [l.product_id]: e.target.value }))}
                placeholder="₪"
                aria-label={`מחיר ${l.title}`}
                className="min-h-11 w-full rounded-md border border-border bg-white py-1 text-center tabular-nums"
              />
              <div className="text-center tabular-nums">{lineCost(l) > 0 ? ils(lineCost(l)) : "—"}</div>
            </React.Fragment>
          ))}
        </div>
        <Line className="mt-2 border-t pt-2">
          <span>עלות</span>
          <b className="font-medium">{ils(total)}</b>
        </Line>
        <Line>
          <span>שולם לספק</span>
          <span className="flex items-center gap-1 font-medium">
            ₪
            <input
              type="number"
              inputMode="decimal"
              min={0}
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
              disabled={!w.ready061}
              aria-label="שולם לספק"
              className="min-h-11 w-24 rounded-md border border-border bg-white px-1 py-1 text-center tabular-nums"
            />
          </span>
        </Line>
      </Box>
      {!w.ready061 && <Muted>כדי לרשום כמה שולם לספק צריך להריץ את מיגרציה 061</Muted>}
      {dirty && (
        <Btn disabled={busy} onClick={() => void save()}>
          {busy ? "שומר…" : "שמור"}
        </Btn>
      )}
      </div>
    </Fold>
  );
}
