"use client";

// The owner's "כסף" (demo board "בעלים ושותף" 3): one week at a time with
// arrows: income (stalls · website), expenses (supplier · pay · other), net;
// and for this week, where the money is (cash with each seller, Bit and PayBox).
// "הספק" (owners only, moved here from the supplier page on 2026-12-09):
// the price per bouquet, the cost and what was paid to the supplier.

import * as React from "react";
import Link from "next/link";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Quiet, ils } from "@/components/staff/ui/kit";
import { useToast } from "@/components/ui/toaster";
import { opsFetch } from "@/lib/staff/ops/client";
import { T } from "@/lib/staff/labels";
import { useJson } from "@/components/staff/ops2/OpsWeek";

type Finance = {
  revenue: { website: number; stalls: number; total: number };
  supplierCost: number;
  expenses: { total: number };
  payroll: number;
  netProfit: number;
};
type MoneyWeek = { weekStart: string; isCurrent: boolean; finance: Finance };
type MoneyData = { current: MoneyWeek | null; recent: MoneyWeek[]; payments: { week: { bit: number; paybox: number; cash: number } } };
type ClosingLite = {
  stalls: { stall: { id: string; name: string }; cashExpected: number; saved: { cash_counted: number | null } | null }[];
  seller?: Record<string, { cash: number | null }>;
};
type SupplyLite = { scheduled: Record<string, { name: string }[]> };

const short = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
};
const friday = (weekStart: string) => {
  const d = new Date(`${weekStart}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 5);
  return d.toISOString().slice(0, 10);
};

export function OwnerMoney() {
  const money = useJson<MoneyData>("/api/staff/money?weeks=12");
  const closing = useJson<ClosingLite>("/api/staff/closing");
  const supply = useJson<SupplyLite>("/api/staff/supply");
  const [i, setI] = React.useState(0);

  const weeks = money.data?.recent ?? [];
  const w = weeks[i];
  const f = w?.finance;
  const out = f ? f.supplierCost + f.payroll + f.expenses.total : 0;

  return (
    <>
      <StaffPageHeader
        title="כסף"
        sub={
          w ? (
            <span className="inline-flex items-center gap-1">
              שבוע {short(friday(w.weekStart))}
              <button type="button" aria-label="שבוע קודם" disabled={i >= weeks.length - 1} className="min-h-11 min-w-11 text-lg disabled:opacity-30" onClick={() => setI(i + 1)}>
                ‹
              </button>
              <button type="button" aria-label="שבוע הבא" disabled={i === 0} className="min-h-11 min-w-11 text-lg disabled:opacity-30" onClick={() => setI(i - 1)}>
                ›
              </button>
            </span>
          ) : undefined
        }
      />
      {money.error && <Quiet>{money.error}</Quiet>}
      {!money.data && !money.error && <Quiet>טוען…</Quiet>}
      {f && (
        <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
          <Box className="py-1">
            <Line>
              <span>הכנסות</span>
              <b className="font-medium">{ils(f.revenue.total)}</b>
            </Line>
            <Line>
              <Muted>דוכנים · אתר</Muted>
              <Muted>
                {ils(f.revenue.stalls)} · {ils(f.revenue.website)}
              </Muted>
            </Line>
            <Line>
              <span>הוצאות</span>
              <b className="font-medium">{ils(out)}</b>
            </Line>
            <Line>
              <Muted>ספק · שכר · אחר</Muted>
              <Muted>
                {ils(f.supplierCost)} · {ils(f.payroll)} · {ils(f.expenses.total)}
              </Muted>
            </Line>
            <Line>
              <b className="font-medium">רווח נקי</b>
              <b className={f.netProfit < 0 ? "text-lg font-medium text-[#7A3A2A]" : "text-lg font-medium"}>{ils(f.netProfit)}</b>
            </Line>
          </Box>
          {w.isCurrent && money.data && (
            <div className="flex flex-col gap-2.5">
              <Muted className="mt-1 lg:mt-0">איפה הכסף</Muted>
              <Box className="py-1">
                {(closing.data?.stalls ?? []).map((s) => {
                  const cash = s.saved?.cash_counted ?? closing.data?.seller?.[s.stall.id]?.cash ?? s.cashExpected;
                  if (!cash) return null;
                  const seller = supply.data?.scheduled[s.stall.id]?.[0]?.name?.split(" ")[0];
                  return (
                    <Line key={s.stall.id}>
                      <span>מזומן אצל {seller ?? s.stall.name}</span>
                      <b className="font-medium">{ils(cash)}</b>
                    </Line>
                  );
                })}
                <Line>
                  <span>ביט ופייבוקס</span>
                  <b className="font-medium">{ils(money.data.payments.week.bit + money.data.payments.week.paybox)}</b>
                </Line>
              </Box>
            </div>
          )}
          <SupplierCosts key={w.weekStart} week={w.weekStart} />
          <Link href="/staff/money?full=1" className="mt-1 lg:col-span-2 min-h-11 py-2 text-center text-sm underline underline-offset-2">
            כל הפירוט: חודש, מתחילת הדרך, הנמכרים ביותר
          </Link>
        </div>
      )}
    </>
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
    <div className="flex flex-col gap-2.5 lg:col-span-2 lg:max-w-3xl">
      <Muted className="mt-1">הספק</Muted>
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
  );
}
