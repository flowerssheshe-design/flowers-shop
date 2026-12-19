"use client";

import * as React from "react";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Pill, Quiet, Segmented, ils } from "@/components/staff/ui/kit";
import { COLORS, Donut, OTHERS } from "@/components/staff/owner/payroll/SummarySection";
import { opsFetch } from "@/lib/staff/ops/client";
import { cn } from "@/lib/utils";
import type { OrderStats } from "@/lib/staff/ops/order-stats";
import { OrdersView } from "@/components/staff/ops/OrdersView";
import type { ShellEmployee } from "@/components/staff/StaffShell";

type Tab = "orders" | "stats";
type Period = "week" | "month" | "quarter";
const PERIODS: { key: Period; label: string }[] = [
  { key: "week", label: "השבוע" },
  { key: "month", label: "30 יום" },
  { key: "quarter", label: "3 חודשים" },
];

/** The owner's / ops manager's "הזמנות": the full orders page, and a statistics tab. */
export function ManagerOrders({ me }: { me: ShellEmployee }) {
  const [tab, setTab] = React.useState<Tab>("orders");
  const tabs = (
    <Segmented
      value={tab}
      onChange={setTab}
      label="הזמנות"
      options={[
        { key: "orders", label: "הזמנות" },
        { key: "stats", label: "סטטיסטיקה" },
      ]}
    />
  );
  if (tab === "orders") return <OrdersView me={me} tabs={tabs} />;
  return (
    <>
      <StaffPageHeader title="הזמנות" sub="סטטיסטיקה" />
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        {tabs}
        <OrdersStats />
      </div>
    </>
  );
}

type Slice = { key: string; name: string; value: number; color: string };

const paint = (rows: { key: string; name: string; value: number }[]): Slice[] => {
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, 4).map((r, i) => ({ ...r, color: COLORS[i % COLORS.length] }));
  const rest = sorted.slice(4).reduce((n, r) => n + r.value, 0);
  return rest > 0 ? [...top, { key: "others", name: "אחרים", value: rest, color: OTHERS }] : top;
};

/** Like the pay summary (owner, 2026-12-10): a colour square, the name, the share in grey, the number. */
function Legend({ slices, unit }: { slices: Slice[]; unit?: (n: number) => string }) {
  const total = slices.reduce((n, x) => n + x.value, 0);
  return (
    <div>
      {slices.map((x) => (
        <div key={x.key} className="flex min-h-10 items-center justify-between gap-2 border-t border-[#ECE8DE] text-[15px]">
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: x.value > 0 ? x.color : "#ECE8DE" }} aria-hidden="true" />
            <span className="truncate">{x.name}</span>
          </span>
          <span className="shrink-0 tabular-nums">
            <span className="text-sm text-muted-foreground">{total ? Math.round((x.value / total) * 100) : 0}%</span> {unit ? unit(x.value) : x.value}
          </span>
        </div>
      ))}
    </div>
  );
}

/** One thin bar split by colour, over its legend. */
function SplitBar({ slices }: { slices: Slice[] }) {
  const total = slices.reduce((n, x) => n + x.value, 0);
  return (
    <div className="mb-2.5 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[#ECE8DE]" aria-hidden="true">
      {total > 0 && slices.filter((x) => x.value > 0).map((x) => <span key={x.key} style={{ width: `${(x.value / total) * 100}%`, background: x.color }} />)}
    </div>
  );
}

function Card({ title, className, children }: { title?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-xl border border-border bg-card p-3.5", className)}>
      {title && <b className="mb-2.5 block font-medium">{title}</b>}
      {children}
    </div>
  );
}

function OrdersStats() {
  const [period, setPeriod] = React.useState<Period>("week");
  const [data, setData] = React.useState<OrderStats | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    opsFetch<OrderStats>(`/api/staff/orders/stats?period=${period}`)
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e instanceof Error ? e.message : "שגיאה"));
    return () => {
      live = false;
    };
  }, [period]);

  return (
    <>
      <div className="flex justify-center gap-1.5" role="tablist" aria-label="תקופה">
        {PERIODS.map((p) => (
          <button key={p.key} type="button" role="tab" aria-selected={period === p.key} onClick={() => setPeriod(p.key)} className="inline-flex min-h-11 items-center">
            <Pill tone={period === p.key ? "ink" : "grey"} className="min-h-8 px-3.5 text-sm">
              {p.label}
            </Pill>
          </button>
        ))}
      </div>
      {error && <Quiet>{error}</Quiet>}
      {!data && !error && <Quiet>טוען…</Quiet>}
      {data && data.orders === 0 && <Quiet>אין הזמנות בתקופה הזאת</Quiet>}
      {data && data.orders > 0 && (() => {
        const sources = paint(data.sources.map((s) => ({ key: s.label, name: s.label, value: s.orders })));
        const bouquets = paint(data.bouquets.map((b) => ({ key: b.title, name: b.title, value: b.qty })));
        const how = paint([
          { key: "pickup", name: "איסוף מדוכן", value: data.pickup },
          { key: "delivery", name: "משלוח", value: data.delivery },
        ]);
        const pay = paint([
          { key: "bit", name: "ביט", value: data.pay.bit },
          { key: "paybox", name: "פייבוקס", value: data.pay.paybox },
          { key: "cash", name: "מזומן", value: data.pay.cash },
        ]);
        return (
          // Two columns on a wide screen, the ring across both; cards in a row share one height,
          // so no empty gaps between them (owner, 2026-12-10).
          <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:gap-3">
            <Card className="lg:col-span-2">
              <Donut
                slices={sources.map((x) => ({ amount: x.value, color: x.color, label: x.name }))}
                format={(n) => (n === 1 ? "הזמנה אחת" : `${n} הזמנות`)}
                total={data.orders}
                top="הכנסה"
                middle={ils(data.revenue)}
                bottom={data.orders === 1 ? "הזמנה אחת" : `${data.orders} הזמנות`}
              />
              <b className="mb-1 mt-3 block text-sm font-medium text-muted-foreground">מאיפה הגיעו</b>
              <Legend slices={sources} />
            </Card>
            <Card title="משלוח או איסוף">
              <SplitBar slices={how} />
              <Legend slices={how} />
            </Card>
            <Card title="איך שילמו">
              <SplitBar slices={pay} />
              <Legend slices={pay} />
            </Card>
            <Card title="הזרים הכי מוזמנים">
              <SplitBar slices={bouquets} />
              <Legend slices={bouquets} />
            </Card>
            <Card title="מי הזמין הכי הרבה">
              {data.customers.map((c, i) => (
                <div key={c.phone || c.name} className="flex min-h-10 items-center justify-between gap-2 border-t border-[#ECE8DE] text-[15px]">
                  <span className="truncate">
                    {i + 1}. {c.name}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    <span className="text-sm text-muted-foreground">{c.orders === 1 ? "הזמנה אחת" : `${c.orders} הזמנות`}</span> {ils(c.total)}
                  </span>
                </div>
              ))}
            </Card>
          </div>
        );
      })()}
    </>
  );
}
