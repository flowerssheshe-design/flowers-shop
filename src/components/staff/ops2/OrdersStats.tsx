"use client";

import * as React from "react";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Chip, Line, Muted, Quiet, Segmented, ils } from "@/components/staff/ui/kit";
import { opsFetch } from "@/lib/staff/ops/client";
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

function Bar({ label, value, max, note }: { label: string; value: number; max: number; note?: string }) {
  return (
    <div className="flex items-center gap-2 py-1.5 text-[15px]">
      <span className="w-28 shrink-0 truncate">{label}</span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-[#E2DED3]">
        <span className="block h-2 rounded-full bg-[#1E2934]" style={{ width: `${max ? Math.max(4, (value / max) * 100) : 0}%` }} />
      </span>
      <span className="w-14 shrink-0 text-end tabular-nums">{note ?? value}</span>
    </div>
  );
}

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%");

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
      <div className="flex flex-wrap gap-1.5">
        {PERIODS.map((p) => (
          <Chip key={p.key} on={period === p.key} onClick={() => setPeriod(p.key)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {error && <Quiet>{error}</Quiet>}
      {!data && !error && <Quiet>טוען…</Quiet>}
      {data && data.orders === 0 && <Quiet>אין הזמנות בתקופה הזאת</Quiet>}
      {data && data.orders > 0 && (
        <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3">
          <div className="grid grid-cols-2 gap-2.5 lg:col-span-2">
            <Box>
              <Muted>הזמנות</Muted>
              <div className="text-2xl font-medium tabular-nums">{data.orders}</div>
            </Box>
            <Box>
              <Muted>הכנסה</Muted>
              <div className="text-2xl font-medium tabular-nums">{ils(data.revenue)}</div>
            </Box>
          </div>
          <Box>
            <b className="font-medium">מאיפה הגיעו</b>
            {data.sources.map((s) => (
              <Bar key={s.label} label={s.label} value={s.orders} max={data.sources[0].orders} note={`${s.orders} · ${pct(s.orders, data.orders)}`} />
            ))}
          </Box>
          <Box>
            <b className="font-medium">הזרים הכי מוזמנים</b>
            {data.bouquets.map((b) => (
              <Bar key={b.title} label={b.title} value={b.qty} max={data.bouquets[0].qty} />
            ))}
          </Box>
          <Box className="py-1">
            <b className="block pt-2 font-medium">מי הזמין הכי הרבה</b>
            {data.customers.map((c, i) => (
              <Line key={c.phone || c.name}>
                <span className="truncate">
                  {i + 1}. {c.name}
                </span>
                <Muted className="shrink-0">
                  {c.orders === 1 ? "הזמנה אחת" : `${c.orders} הזמנות`} · {ils(c.total)}
                </Muted>
              </Line>
            ))}
          </Box>
          <div className="grid grid-cols-2 gap-2.5">
            <Box>
              <Muted>משלוח / איסוף</Muted>
              <div className="tabular-nums">
                {pct(data.delivery, data.orders)} / {pct(data.pickup, data.orders)}
              </div>
            </Box>
            <Box>
              <Muted>ביט · פייבוקס · מזומן</Muted>
              <div className="tabular-nums">
                {data.pay.bit} · {data.pay.paybox} · {data.pay.cash}
              </div>
            </Box>
          </div>
        </div>
      )}
    </>
  );
}
