"use client";

// The top of the owner's "השבוע" (owner, 2026-12-30): what waits for them, one
// line per kind with how many. A line leads to the page where it is done, open
// at the right place (the owner's choice over handling it here). Nothing left:
// nothing shows.

import * as React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Box, Pill, ils } from "@/components/staff/ui/kit";
import { refundsOwed, waitingOrders } from "@/lib/staff/ops/orders";
import type { StaffOrder } from "@/lib/staff/ops/types";
import type { WeekPlan } from "@/lib/staff/owner/week-plan-types";
import { stillAsking } from "@/lib/staff/owner/week-now";
import type { WorkRequestsResponse } from "@/lib/staff/work/friday-requests";

export type OrdersLite = { weekStart?: string; orders: StaffOrder[]; upcoming?: StaffOrder[]; stalls?: { id: string; name: string }[] };

/** A row that only leads to a page. */
export function GoRow({ href, title, alert, children }: { href: string; title: string; /** Something to do there. */ alert?: boolean; children?: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-[54px] items-center justify-between gap-3 border-t border-line text-[15px] transition first:border-t-0 active:opacity-70">
      <span className="shrink-0 font-medium">{title}</span>
      <span className="flex min-w-0 items-center gap-2 tabular-nums">
        <span className={alert ? "min-w-0 truncate text-attention-ink" : "min-w-0 truncate"}>{children}</span>
        <ChevronLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </span>
    </Link>
  );
}

const Count = ({ children }: { children: React.ReactNode }) => <Pill tone="wait">{children}</Pill>;

/** Something else to do: "לשלוח הזמנה לספק", "להעביר שכר". */
export type Todo = { key: string; title: string; href: string; end: string };

export function ToHandle({
  orders,
  plan,
  requests,
  joining,
  todos = [],
}: {
  orders: OrdersLite | null;
  plan: WeekPlan | null;
  requests: WorkRequestsResponse | null;
  /** How many signed up and wait for an answer. */
  joining: number;
  todos?: Todo[];
}) {
  const waiting = orders ? waitingOrders(orders).length : 0;
  const refund = orders ? refundsOwed(orders).reduce((n, o) => n + (o.refund_due ?? 0), 0) : 0;
  const askers = plan && !plan.closed && requests && requests.friday === plan.friday ? stillAsking(plan, requests.people).length : 0;
  if (waiting + refund + askers + joining + todos.length === 0) return null;

  return (
    <Box role="region" aria-label="לטפל" className="border-attention/40 py-0.5">
      {waiting > 0 && (
        <GoRow href="/staff/orders?show=pending" title="הזמנות לאישור">
          <Count>{waiting}</Count>
        </GoRow>
      )}
      {askers > 0 && (
        <GoRow href="/staff/payroll?show=askers" title="רוצים לעבוד בשישי">
          <Count>{askers}</Count>
        </GoRow>
      )}
      {joining > 0 && (
        <GoRow href="/staff/team" title="רוצים להצטרף לצוות">
          <Count>{joining}</Count>
        </GoRow>
      )}
      {refund > 0 && (
        <GoRow href="/staff/orders?show=refund" title="להחזיר כסף ללקוחות">
          <Count>{ils(refund)}</Count>
        </GoRow>
      )}
      {todos.map((t) => (
        <GoRow key={t.key} href={t.href} title={t.title} alert>
          {t.end}
        </GoRow>
      ))}
    </Box>
  );
}
