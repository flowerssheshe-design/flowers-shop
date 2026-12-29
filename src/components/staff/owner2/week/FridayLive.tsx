"use client";

// Friday as it goes: sold and money in, what is out of the ordinary, and a line
// per subject. No profit here: the costs come first, so it would look like a loss.

import * as React from "react";
import { Box, Muted, Pill, ils } from "@/components/staff/ui/kit";
import { Some } from "@/components/staff/ui/Some";
import { FoldRow, Lead } from "@/components/staff/owner/payroll/FlowParts";
import { useJson } from "@/components/staff/ops2/OpsWeek";
import { compareClosings } from "@/lib/staff/owner/closing-compare";
import { stallsOdd, supplierOdd } from "@/lib/staff/owner/week-now";
import type { WeekPlan } from "@/lib/staff/owner/week-plan-types";
import { OddRows, type SupplierWeek } from "./OddRows";
import { StallDetail, type ClosingLite } from "./StallDetail";
import { TasksRow } from "./TasksRow";
import { TeamRow } from "./TeamRow";
import { GoRow, type OrdersLite } from "./ToHandle";

type SupplyLite = {
  stalls: { id: string; is_open?: boolean }[];
  scheduled: Record<string, { name: string }[]>;
  openedAt?: Record<string, string>;
  closedAt?: Record<string, string>;
  marks?: { collected?: Record<string, string> };
};
type MoneyLite = { current: { finance: { revenue: { total: number } } } | null };

const israelTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" }).format(new Date());

export function FridayLive({
  week,
  closing,
  orders,
  ordersError,
  plan,
  planError,
  handle,
}: {
  week: string;
  closing: ReturnType<typeof useJson<ClosingLite>>;
  orders: OrdersLite | null;
  ordersError: string | null;
  plan: WeekPlan | null;
  planError: string | null;
  /** "לטפל", between the numbers and the rest. */
  handle: React.ReactNode;
}) {
  const supply = useJson<SupplyLite>("/api/staff/supply").data;
  const money = useJson<MoneyLite>("/api/staff/money?weeks=1").data;
  const supplier = useJson<SupplierWeek>(`/api/staff/supplier/weeks?week=${week}`).data;
  const [open, setOpen] = React.useState<string | null>(null);
  const [stall, setStall] = React.useState<string | null>(null);
  const [now, setNow] = React.useState<string | null>(null);
  React.useEffect(() => {
    const tick = () => setNow(israelTime());
    tick();
    const t = window.setInterval(tick, 60_000);
    return () => window.clearInterval(t);
  }, []);
  const row = (key: string) => ({ open: open === key, onToggle: () => setOpen(open === key ? null : key) });

  const c = closing.data;
  const gaps = new Map((c ? compareClosings(c.stalls, c.seller ?? {}) : []).map((g) => [g.stall_id, g]));
  const isOpen = new Map((supply?.stalls ?? []).map((s) => [s.id, s.is_open === true]));
  const starts = new Map((plan?.slots ?? []).filter((s) => s.kind === "stall" && s.stallId).map((s) => [s.stallId!, s.start]));
  const stalls = (c?.stalls ?? []).map((s) => {
    const id = s.stall.id;
    const sold = s.totals.sold + s.totals.orders;
    const had = s.lines.reduce((n, l) => n + l.dropped + l.transfers_in - l.transfers_out, 0);
    const closed = Boolean(s.saved || c?.seller?.[id] || supply?.closedAt?.[id]);
    const opened = closed || isOpen.get(id) === true || Boolean(supply?.openedAt?.[id]) || s.totals.sold > 0;
    const out = closed ? [] : s.lines.filter((l) => l.dropped > 0 && l.dropped + l.transfers_in - l.transfers_out - l.sold - l.orders <= 0).map((l) => l.title);
    const gap = gaps.get(id);
    return { s, id, name: s.stall.name, sold, had, closed, opened, out, start: starts.get(id) ?? null, cashGap: gap?.cashGap ?? null, leftGap: gap?.leftGap ?? null };
  });
  const odd = [...supplierOdd(supplier?.weekStart === week ? supplier : null), ...stallsOdd(supply && now ? stalls : [], now ?? "00:00")];
  const trouble = (x: (typeof stalls)[number]) => (x.out.length > 0 || x.cashGap || x.leftGap ? 0 : x.opened ? 1 : 2);
  const sorted = [...stalls].sort((a, b) => trouble(a) - trouble(b));
  const sold = stalls.reduce((n, x) => n + x.sold, 0);
  const had = stalls.reduce((n, x) => n + x.had, 0);
  const openNow = stalls.filter((x) => x.opened && !x.closed).length;
  const closedNow = stalls.filter((x) => x.closed).length;
  const dropped = stalls.filter((x) => x.s.dropped).length;
  const collected = Object.keys(supply?.marks?.collected ?? {}).length;
  const web = orders?.orders.filter((o) => o.status !== "cancelled") ?? null;
  const webDone = web?.filter((o) => o.status === "completed").length ?? 0;

  return (
    <>
      <div className="flex gap-10 px-1">
        <Lead label="זרים שנמכרו" value={c ? `${sold} / ${had}` : "…"} />
        <Lead label="מכירות" value={money ? ils(money.current?.finance.revenue.total ?? 0) : "…"} />
      </div>
      {handle}
      {odd.length > 0 && (
        <Box role="region" aria-label="חריגים" className="py-0.5">
          <OddRows list={odd} row={row} />
        </Box>
      )}
      <Box className="py-0.5">
        <FoldRow
          title="דוכנים"
          end={!c ? (closing.error ? "לא נטען" : "…") : closedNow > 0 ? `${closedNow} מתוך ${stalls.length} נסגרו` : `${openNow} מתוך ${stalls.length} פתוחים`}
          {...row("stalls")}
        >
          <Some
            list={sorted}
            row={(x) => (
              <FoldRow
                key={x.id}
                title={<span className="font-normal">{x.name}</span>}
                sub={supply?.scheduled[x.id]?.[0]?.name}
                end={x.s.dropped ? <bdi dir="ltr">{`${x.sold} / ${x.had}`}</bdi> : <Muted>אין עדיין זרים</Muted>}
                endSub={x.closed ? "נסגר" : x.out.length > 0 ? <span className="text-attention-ink">נגמרו {x.out.length}</span> : x.s.dropped && !x.opened ? "עוד לא נפתח" : undefined}
                open={stall === x.id}
                onToggle={() => setStall(stall === x.id ? null : x.id)}
              >
                <StallDetail s={x.s} digital={c?.digital?.[x.id] ?? 0} closed={c?.seller?.[x.id]} />
              </FoldRow>
            )}
          />
        </FoldRow>
        <GoRow href="/staff/orders" title="הזמנות מהאתר">
          {!web ? (
            ordersError ? (
              "לא נטען"
            ) : (
              "…"
            )
          ) : web.length > 0 && webDone === web.length ? (
            <span className="text-success">{web.length} הגיעו ✓</span>
          ) : web.length === 0 ? (
            "אין"
          ) : (
            `${webDone} מתוך ${web.length} הגיעו`
          )}
        </GoRow>
        {c && dropped < stalls.length && (
          <FoldRow title="הנהג" end={collected > 0 ? `אסף מ-${collected} מתוך ${stalls.length}` : <Pill tone="grey">{`חילק ל-${dropped} מתוך ${stalls.length}`}</Pill>} />
        )}
        <TeamRow plan={plan} error={planError} {...row("team")} />
        <TasksRow week={week} {...row("tasks")} />
      </Box>
    </>
  );
}
