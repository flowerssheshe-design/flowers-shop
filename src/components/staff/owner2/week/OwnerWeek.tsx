"use client";

// The owner's "השבוע" (owner, 2026-12-30): the same page all week. Before Friday
// what is ready, on Friday how it goes, and after it how it went. What waits for
// the owner is on top, each leading to where it is done; every subject is one
// line that opens in place.

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Store } from "lucide-react";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Box, ils } from "@/components/staff/ui/kit";
import { FoldRow, shekels } from "@/components/staff/owner/payroll/FlowParts";
import { useJson } from "@/components/staff/ops2/OpsWeek";
import { SplitTask } from "@/components/staff/ops2/SplitTask";
import { useApplications } from "@/components/staff/team/JoinRequests";
import type { PaymentsView } from "@/lib/staff/owner/payments";
import type { SummaryResponse } from "@/lib/staff/owner/week-summary-server";
import type { WeekPlan } from "@/lib/staff/owner/week-plan-types";
import { compareClosings } from "@/lib/staff/owner/closing-compare";
import { STAFF_SOON_DAYS, SUPPLIER_SOON_HOURS, daysTo, payToSend, staffing, stallsOdd, weekPhase, type Odd } from "@/lib/staff/owner/week-now";
import type { WorkRequestsResponse } from "@/lib/staff/work/friday-requests";
import { addDays } from "@/lib/staff/week";
import { FridayLive } from "./FridayLive";
import { SplitRow, type SplitView } from "./SplitRow";
import type { ClosingLite } from "./StallDetail";
import { TasksRow } from "./TasksRow";
import { TeamRow } from "./TeamRow";
import { GoRow, ToHandle, type OrdersLite, type Todo } from "./ToHandle";
import { WeekRecap, summaryUrl } from "./WeekRecap";

type SupplierLite = { week: { supplierOrderAt: string }; supplierOrderedAt: string | null; lines: { final_qty: number }[] };

const short = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
/** "יום שלישי ב-12:00". */
function lockLabel(iso: string): string {
  const at = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", ...o }).format(at);
  return `${f({ weekday: "long" })} ב-${f({ hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

/** `week`: the business week that runs now; `today`: the date in Israel. Both from the server, like the data. */
export function OwnerWeek({ week: current, today }: { week: string; today: string }) {
  const [week, setWeek] = React.useState(current);
  const [splitting, setSplitting] = React.useState(false);
  if (splitting) return <SplitTask onBack={() => setSplitting(false)} />;
  const go = (days: number) => () => setWeek(addDays(week, days));
  return (
    <>
      <StaffPageHeader title="השבוע" />
      <div className="flex flex-col gap-3 lg:max-w-3xl">
        <div className="-mt-3 flex items-center gap-1">
          <IconButton label="השבוע הקודם" onClick={go(-7)} className="-ms-2.5 hover:bg-accent">
            <ChevronRight className="size-5" aria-hidden="true" />
          </IconButton>
          <span className="min-w-20 text-center text-[15px] tabular-nums" aria-live="polite">
            שישי {short(addDays(week, 5))}
          </span>
          <IconButton label="השבוע הבא" onClick={go(7)} disabled={week >= current} className="hover:bg-accent disabled:opacity-30">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </IconButton>
          {/* Statistics and management of the stalls: always here, in every part of the week. */}
          <Link href="/staff/summary/stalls" className="ms-auto inline-flex min-h-11 items-center active:opacity-70">
            <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-secondary px-3.5 text-[15px]">
              <Store className="size-4" aria-hidden="true" />
              דוכנים
            </span>
          </Link>
        </div>
        {week === current ? <ThisWeek week={week} today={today} onSplit={() => setSplitting(true)} onLastWeek={go(-7)} /> : <WeekRecap key={week} week={week} />}
      </div>
    </>
  );
}

function ThisWeek({ week, today, onSplit, onLastWeek }: { week: string; today: string; onSplit: () => void; onLastWeek: () => void }) {
  const friday = addDays(week, 5);
  const phase = weekPhase(week, today);
  const orders = useJson<OrdersLite>("/api/staff/orders");
  const plan = useJson<WeekPlan>(`/api/staff/payroll/week?week=${week}`);
  const requests = useJson<WorkRequestsResponse>(`/api/staff/work-requests?friday=${friday}`);
  const applications = useApplications();
  const pay = useJson<{ payments: PaymentsView | null }>("/api/staff/payroll");

  const owed = payToSend(pay.data?.payments?.weeks ?? [], today);
  const todos: Todo[] = owed ? [{ key: "pay", title: `להעביר שכר של שישי ${short(addDays(owed.weekStart, 5))}`, href: `/staff/payroll?show=pay&week=${owed.weekStart}`, end: ils(owed.left) }] : [];
  if (plan.data && phase === "before" && daysTo(today, friday) <= STAFF_SOON_DAYS) {
    const { missing } = staffing(plan.data);
    if (missing.length > 0)
      todos.unshift({
        key: "staff",
        title: missing.length === 1 ? "חסר עובד" : "חסרים עובדים",
        href: "/staff/payroll?show=missing",
        end: missing.length === 1 ? missing[0].slot.label : `${missing.length} מקומות`,
      });
  }
  const handle = (more: Todo[] = []) => (
    <ToHandle
      orders={orders.data}
      plan={phase === "after" ? null : plan.data}
      requests={requests.data}
      joining={applications.data?.applications.length ?? 0}
      todos={[...more, ...todos]}
    />
  );

  if (phase === "before") return <Before week={week} today={today} plan={plan} orders={orders} handle={handle} onSplit={onSplit} onLastWeek={onLastWeek} />;
  if (phase === "friday") return <OnFriday week={week} plan={plan} orders={orders} handle={handle()} />;
  return <After week={week} handle={handle()} />;
}

/** The days after Friday: a stall the ops manager did not close yet still shows what its seller counted. */
function After({ week, handle }: { week: string; handle: React.ReactNode }) {
  const closing = useJson<ClosingLite>("/api/staff/closing").data;
  const open = (closing?.stalls ?? []).filter((s) => !s.saved && (s.dropped || closing!.seller?.[s.stall.id]));
  const more: Odd[] = [
    ...(open.length > 0
      ? [
          {
            key: "unclosed",
            title: open.length === 1 ? `${open[0].stall.name} עוד לא נסגר אצל מנהל התפעול` : `${open.length} דוכנים עוד לא נסגרו אצל מנהל התפעול`,
            lines: open.length > 1 ? open.map((s) => ({ name: s.stall.name, amount: "" })) : undefined,
          },
        ]
      : []),
    ...stallsOdd(
      compareClosings(open, closing?.seller ?? {}).map((g) => ({ id: g.stall_id, name: g.name, opened: true, start: null, cashGap: g.cashGap, leftGap: g.leftGap })),
      "00:00",
    ),
  ];
  return (
    <>
      {handle}
      <WeekRecap week={week} more={more} />
    </>
  );
}

type Source<T> = { data: T | null; error: string | null };

/** Friday: live, and once every stall was closed by the ops manager, how it went. */
function OnFriday({ week, plan, orders, handle }: { week: string; plan: Source<WeekPlan>; orders: Source<OrdersLite>; handle: React.ReactNode }) {
  const closing = useJson<ClosingLite>("/api/staff/closing");
  const stalls = closing.data?.stalls ?? [];
  if (stalls.length > 0 && stalls.every((s) => s.saved)) {
    return (
      <>
        {handle}
        <WeekRecap week={week} />
      </>
    );
  }
  return <FridayLive week={week} closing={closing} orders={orders.data} ordersError={orders.error} plan={plan.data} planError={plan.error} handle={handle} />;
}

function Before({
  week,
  today,
  plan,
  orders,
  handle,
  onSplit,
  onLastWeek,
}: {
  week: string;
  today: string;
  plan: Source<WeekPlan>;
  orders: Source<OrdersLite>;
  handle: (more: Todo[]) => React.ReactNode;
  onSplit: () => void;
  onLastWeek: () => void;
}) {
  const sup = useJson<SupplierLite>("/api/staff/supplier");
  const split = useJson<SplitView>("/api/staff/inventory/split");
  const [open, setOpen] = React.useState<string | null>(null);
  const row = (key: string) => ({ open: open === key, onToggle: () => setOpen(open === key ? null : key) });
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => setNow(Date.now()), []);

  const total = sup.data?.lines.reduce((n, l) => n + (l.final_qty || 0), 0) ?? 0;
  const lock = sup.data && !sup.data.supplierOrderedAt ? sup.data.week.supplierOrderAt : null;
  const left = lock && now !== null ? (Date.parse(lock) - now) / 3_600_000 : null;
  const orderNow = lock !== null && left !== null && left <= SUPPLIER_SOON_HOURS;
  const web = orders.data?.orders.filter((o) => o.status !== "cancelled").length;
  const wait = (error: string | null) => (error ? "לא נטען" : "…");

  return (
    <>
      {handle(orderNow ? [{ key: "supplier", title: "לשלוח הזמנה לספק", href: "/staff/supplier", end: left! < 0 ? "עבר הזמן" : `עד ${lockLabel(lock!)}` }] : [])}
      <Box className="py-0.5">
        <GoRow href="/staff/orders" title="הזמנות מהאתר">
          {web ?? wait(orders.error)}
        </GoRow>
        {/* When it has to be sent now, it is on top. */}
        {!orderNow && (
          <GoRow href="/staff/supplier" title="הזמנה לספק">
            {!sup.data ? wait(sup.error) : lock ? `${total} זרים · עד ${lockLabel(lock)}` : <span className="text-success">{total} זרים ✓</span>}
          </GoRow>
        )}
        {split.data ? <SplitRow data={split.data} onChange={onSplit} /> : !split.error && <FoldRow title="חלוקה לדוכנים" end="…" />}
        <TeamRow plan={plan.data} error={plan.error} {...row("team")} />
        <TasksRow week={week} {...row("tasks")} />
        {/* Sunday and Monday the last Friday is still what they ask about. */}
        {daysTo(today, addDays(week, 5)) >= 4 && <LastFriday week={addDays(week, -7)} onOpen={onLastWeek} />}
      </Box>
    </>
  );
}

function LastFriday({ week, onOpen }: { week: string; onOpen: () => void }) {
  const { data } = useJson<SummaryResponse>(summaryUrl(week));
  return (
    <button type="button" onClick={onOpen} className="flex min-h-[54px] w-full items-center justify-between gap-3 border-t border-line text-start text-[15px] active:opacity-70">
      <span className="font-medium">שישי שעבר</span>
      <span className="flex items-center gap-2 tabular-nums">
        {data && `רווח ${shekels(data.summary.big.net)}`}
        <ChevronLeft className="size-4 text-muted-foreground" aria-hidden="true" />
      </span>
    </button>
  );
}
