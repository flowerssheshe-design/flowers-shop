"use client";

// The owner's "כסף" (owner 2026-12-20, like the "דוכנים" page): a period
// slider (one Friday, or a range), the net profit, then one surface of rows
// that open in place (2026-12-28: not a page of squares): income (stalls ·
// website), expenses (supplier · pay · other) and how it was paid. For a range
// also a bar per Friday. "הספק" (owners only, moved here from
// the supplier page on 2026-12-09): one week's price per bouquet, cost, paid.

import * as React from "react";
import Link from "next/link";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { MoneyField, SaveNote, useAutosave } from "@/components/staff/ui/autosave";
import { lineTotal, unitFromTotal } from "@/lib/staff/owner/unit-cost";
import { Box, Muted, ils } from "@/components/staff/ui/kit";
import { opsFetch } from "@/lib/staff/ops/client";
import { T } from "@/lib/staff/labels";
import { useJson } from "@/components/staff/ops2/OpsWeek";
import { FoldRow, Head, Lead, PartLine } from "@/components/staff/owner/payroll/FlowParts";
import { COLORS } from "@/components/staff/owner/payroll/SummarySection";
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
/** The minus stays on the left of the number inside Hebrew text. */
const money = (n: number) => <bdi dir="ltr">{signed(n)}</bdi>;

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
  const fridays = chosen.map((w) => friday(w.weekStart)).sort();
  /** One row open at a time; it stays open while the period changes. */
  const [open, setOpen] = React.useState<string | null>(null);
  const rowOf = (key: string) => ({ open: open === key, onToggle: () => setOpen(open === key ? null : key) });
  const most = Math.max(1, t.income, out);
  const notYet = single !== null && friday(single) > today;

  return (
    <>
      <StaffPageHeader title="כסף" />
      {tabs}
      <div className="flex flex-col gap-5 lg:max-w-3xl">
        <PeriodSlider value={periodKey} onChange={pick} />
        {money.error && <Muted className="py-6 text-center">{money.error}</Muted>}
        {!data && !money.error && <Muted className="py-6 text-center">טוען…</Muted>}
        {data && chosen.length === 0 && <Muted className="py-6 text-center">אין נתונים לתקופה הזאת</Muted>}
        {data && chosen.length > 0 && (
          <>
            <div className="px-1">
              <Lead label="רווח נקי" value={signed(t.net)} tone={t.net < 0 ? "text-attention-ink" : "text-success"}>
                {/* Two lines are always kept, so the rows stay in place when the period changes. */}
                <div className="min-h-10 max-w-md text-[13px] leading-5 text-muted-foreground">
                  {notYet
                    ? "השישי עוד לא היה, אז ההוצאות צפויות והמכירות עוד לא נכנסו"
                    : `${fridays.length === 1 ? `שישי ${short(fridays[0])}` : `${fridays.length} ימי שישי, ${short(fridays[0])} עד ${short(fridays[fridays.length - 1])}`}${t.income === 0 ? " · לא נכנסו מכירות" : ""}`}
                </div>
              </Lead>
            </div>

            <Box className="py-0.5">
              <SplitRow
                title="הכנסות"
                total={t.income}
                most={most}
                color={COLORS[1]}
                parts={[
                  ["דוכנים", t.stalls, COLORS[0]],
                  ["אתר", t.website, COLORS[3]],
                ]}
                {...rowOf("in")}
              />
              <SplitRow
                title="הוצאות"
                total={out}
                most={most}
                color={COLORS[0]}
                parts={[
                  ["ספק", t.supplier, COLORS[2]],
                  ["שכר", t.pay, COLORS[1]],
                  ["אחר", t.other, COLORS[4]],
                ]}
                {...rowOf("out")}
              />
              {paid && <PaidRow paid={paid} {...rowOf("paid")} />}
              {single && <SupplierCosts key={single} week={single} onSaved={() => void money.reload()} {...rowOf("supplier")} />}
            </Box>

            {chosen.length > 1 && <NetBars key={periodKey} weeks={[...chosen].sort((a, b) => a.weekStart.localeCompare(b.weekStart))} />}
            <Link href="/staff/money?full=1" className="inline-flex min-h-11 items-center self-start px-1 text-sm underline underline-offset-2">
              כל הפירוט: חודש, מתחילת הדרך, הנמכרים ביותר
            </Link>
          </>
        )}
      </div>
    </>
  );
}

type Part = [label: string, amount: number, color: string];
type Opening = { open: boolean; onToggle: () => void };

const shareOf = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

/** A thin bar; `of` is what its full width stands for. */
function ThinBar({ parts, of }: { parts: Part[]; of: number }) {
  return (
    <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-line" aria-hidden="true">
      {parts.map(([label, n, color]) => (
        <span key={label} className="transition-all duration-300" style={{ width: `${(Math.max(0, n) / of) * 100}%`, backgroundColor: color }} />
      ))}
    </span>
  );
}

/** Income or expenses: one calm bar on a shared scale; opened, it splits into its parts. */
function SplitRow({ title, total, most, color, parts, open, onToggle }: { title: string; total: number; most: number; color: string; parts: Part[] } & Opening) {
  return (
    <FoldRow
      title={title}
      end={money(total)}
      bar={<ThinBar of={most} parts={open ? parts : parts.map(([label, n]) => [label, n, color])} />}
      open={open}
      onToggle={onToggle}
    >
      {parts.map(([label, n, c]) => (
        <PartLine key={label} color={c} name={label} share={shareOf(n, total)} amount={ils(n)} />
      ))}
    </FoldRow>
  );
}

/** How the income was paid: the two biggest in a word, opened to all of them. */
function PaidRow({ paid, open, onToggle }: { paid: Paid } & Opening) {
  const parts: Part[] = [
    ["מזומן", paid.cash, COLORS[0]],
    ["ביט", paid.bit, COLORS[3]],
    ["פייבוקס", paid.paybox, COLORS[4]],
  ];
  if (paid.other > 0) parts.push(["אחר", paid.other, COLORS[2]]);
  const total = parts.reduce((a, [, n]) => a + n, 0);
  const top = [...parts]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([label, n]) => `${label} ${shareOf(n, total)}%`)
    .join(" · ");
  const waiting = paid.pending.count > 0;
  return (
    <FoldRow
      title="איך שילמו"
      sub={waiting && <span className="truncate">מחכים לתשלום ({paid.pending.count}) · {ils(paid.pending.amount)}</span>}
      end={<span className="text-sm text-muted-foreground">{top || "עוד אין תשלומים"}</span>}
      open={open}
      onToggle={onToggle}
    >
      {total > 0 && (
        <div className="pb-1.5">
          <ThinBar parts={parts} of={total} />
        </div>
      )}
      {parts.map(([label, n, c]) => (
        <PartLine key={label} color={c} name={label} share={shareOf(n, total)} amount={ils(n)} />
      ))}
    </FoldRow>
  );
}

/** The net profit of each Friday in a range; a loss is terracotta. Tap a bar for its exact number. */
function NetBars({ weeks }: { weeks: MoneyWeek[] }) {
  const [picked, setPicked] = React.useState<number | null>(null);
  const nets = weeks.map((w) => w.finance.netProfit);
  const peak = Math.max(1, ...nets.map(Math.abs));
  const labeled = weeks.length <= 8;
  const shown = picked === null ? null : weeks[picked];
  return (
    <div className="flex flex-col gap-2">
      <Head
        end={
          shown && (
            <span className="tabular-nums text-foreground">
              {short(friday(shown.weekStart))} · {money(shown.finance.netProfit)}
            </span>
          )
        }
      >
        רווח לפי שישי
      </Head>
      <div className={cn("flex items-end gap-1 px-1", labeled ? "h-32" : "h-20")}>
        {weeks.map((w, i) => {
          const v = nets[i];
          return (
            <button
              key={w.weekStart}
              type="button"
              onClick={() => setPicked(picked === i ? null : i)}
              aria-label={`${short(friday(w.weekStart))}: ${signed(v)}`}
              aria-pressed={picked === i}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5"
            >
              {labeled && <span className="whitespace-nowrap text-[11px] tabular-nums">{money(Math.round(v))}</span>}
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
    </div>
  );
}

type CostLine = { product_id: string; title: string; ordered: number; received: number | null; unit_cost: number | null };
type CostWeek = { weekStart: string; paid: number | null; ready061: boolean; lines: CostLine[] };

const COST_GRID = "grid grid-cols-[minmax(0,1fr)_5.25rem_6rem] items-center gap-x-2";
const FIELD = "w-full border-transparent bg-line px-2";
const saveWeek = (body: Record<string, unknown>) => opsFetch("/api/staff/supplier/weeks", { method: "PATCH", body });

/** One bouquet: the price of one or of all of them; each fills the other, and it saves by itself. */
function CostRow({ line, week, onSaved, onChange }: { line: CostLine; week: string; onSaved: () => void; onChange: (unit: number | null) => void }) {
  const qty = line.received ?? line.ordered;
  const field = useAutosave<number | null>({
    value: line.unit_cost || null,
    save: (unit_cost) => saveWeek({ week, lines: [{ product_id: line.product_id, unit_cost }] }),
    onSaved,
  });
  const set = (v: number | null) => {
    field.set(v);
    onChange(v);
  };
  const unit = { ...field, set };
  const all = {
    ...field,
    value: field.value === null ? null : lineTotal(field.value, qty),
    set: (v: number | null) => set(v === null ? null : unitFromTotal(v, qty)),
  };
  return (
    <div className="border-t border-line py-1.5">
      <div className={COST_GRID}>
        <span className="min-w-0">
          <span className="line-clamp-2 break-words text-[15px] leading-tight">{line.title}</span>
          <span className="block text-[13px] text-muted-foreground">{qty === 1 ? "זר אחד" : `${qty} זרים`}</span>
        </span>
        <MoneyField label={`מחיר לזר: ${line.title}`} field={unit} className={FIELD} />
        <MoneyField label={`סך הכול: ${line.title}`} field={all} className={FIELD} />
      </div>
      <SaveNote field={field} />
    </div>
  );
}

function PaidField({ week, paid, total, onSaved }: { week: string; paid: number | null; total: number; onSaved: () => void }) {
  const field = useAutosave<number | null>({ value: paid, save: (v) => saveWeek({ week, paid: v }), onSaved });
  return (
    <>
      <div className="flex min-h-[52px] items-center justify-between gap-2 text-[15px]">
        <span>שילמתי לספק</span>
        <span className="flex items-center gap-2">
          {total > 0 && field.value !== total && (
            <button type="button" onClick={() => field.set(total, true)} className="min-h-11 text-sm underline underline-offset-2">
              הכול
            </button>
          )}
          <MoneyField label="שילמתי לספק" field={field} className="w-24 border-transparent bg-line px-2" />
        </span>
      </div>
      <SaveNote field={field} />
    </>
  );
}

/** The week's supplier money: what each bouquet cost (× what came, or what was ordered), all of it, and what was paid. */
function SupplierCosts({ week, open, onToggle, onSaved }: { week: string; onSaved: () => void } & Opening) {
  const [w, setW] = React.useState<CostWeek | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  /** Typed and maybe not saved yet, so the sum moves while typing. */
  const [typed, setTyped] = React.useState<Record<string, number | null>>({});

  const load = React.useCallback(async () => {
    try {
      setW(await opsFetch<CostWeek>(`/api/staff/supplier/weeks?week=${week}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : T.loadError);
    }
  }, [week]);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (error && !w) return <FoldRow title="הספק" sub={<span className="whitespace-normal">{error}</span>} />;
  // The row holds its place while the week loads.
  if (!w) return <FoldRow title="הספק" end={<span className="text-sm text-muted-foreground">…</span>} />;
  const lines = w.lines.filter((l) => (l.received ?? l.ordered) > 0);
  if (lines.length === 0 && w.paid === null) return null;

  const unitOf = (l: CostLine) => (l.product_id in typed ? typed[l.product_id] : l.unit_cost) || 0;
  const total = Math.round(lines.reduce((a, l) => a + lineTotal(unitOf(l), l.received ?? l.ordered), 0) * 100) / 100;
  const missing = lines.filter((l) => unitOf(l) === 0).length;
  const saved = () => {
    void load();
    onSaved();
  };

  return (
    <FoldRow
      title="הספק"
      end={
        <span className="text-sm text-muted-foreground">
          עלות {ils(total)}
          {w.paid !== null ? ` · שולם ${ils(w.paid)}` : ""}
        </span>
      }
      sub={missing > 0 && <span className="text-attention-ink">{missing === 1 ? "חסר מחיר לזר אחד" : `חסר מחיר ל-${missing} זרים`}</span>}
      open={open}
      onToggle={onToggle}
    >
      <Muted className="pb-1.5 text-[13px]">כותבים מחיר לזר או סך הכול, והשני מתמלא לבד.</Muted>
      <div className={cn(COST_GRID, "pb-1 text-center text-[13px] text-muted-foreground")}>
        <span />
        <span>לזר</span>
        <span>סך הכול</span>
      </div>
      {lines.map((l) => (
        <CostRow key={l.product_id} line={l} week={w.weekStart} onSaved={saved} onChange={(v) => setTyped((t) => ({ ...t, [l.product_id]: v }))} />
      ))}
      <div className="flex min-h-12 items-center justify-between gap-2 border-t border-line text-[15px]">
        <span>סך הכול לכל הזרים</span>
        <b className="text-lg font-medium tabular-nums">{ils(total)}</b>
      </div>
      {w.ready061 ? (
        <PaidField week={w.weekStart} paid={w.paid} total={total} onSaved={saved} />
      ) : (
        <Muted className="pt-1.5">כדי לרשום כמה שולם לספק צריך להריץ את מיגרציה 061</Muted>
      )}
    </FoldRow>
  );
}
