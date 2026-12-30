"use client";

import * as React from "react";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { ErrorState, LoadingState, Tabs, useStaffJson } from "@/components/staff/owner/shared";
import { Fold, Warn, ils } from "@/components/staff/ui/kit";
import { IconButton } from "@/components/staff/ui/IconButton";
import { CalendarDays, ChartPie, HandCoins, Pencil, Plus } from "lucide-react";
import { MONEY_TABS, PageTabs } from "@/components/staff/ui/PageTabs";
import { useToast } from "@/components/ui/toaster";
import { T } from "@/lib/staff/labels";
import { cn } from "@/lib/utils";
import type { PayrollResponse } from "@/lib/staff/owner/pay-summary";
import { P } from "./labels";
import { RatesSection } from "./RatesSection";
import { EntriesSection, EntryForm } from "./EntriesSection";
import { SummarySection } from "./SummarySection";
import { PaymentsSection } from "./PaymentsSection";
import { WeekPlanSection } from "./WeekPlanSection";

type Tab = "week" | "pay" | "rates" | "paid";
/** Where to open: "לשלם", the first empty place of the week, or who asked to work. */
export type PayrollShow = "pay" | "missing" | "askers";

const PARTS = [
  { key: "week", label: "ניהול השבוע", Icon: CalendarDays },
  { key: "pay", label: "לשלם", Icon: HandCoins },
  { key: "rates", label: "קביעת שכר", Icon: Pencil },
  { key: "paid", label: "שולם עד עכשיו", Icon: ChartPie },
] as const;

/**
 * The pay page (/staff/payroll), owners only (owner, 2026-12-09): four tabs.
 * "ניהול השבוע" (who works on Friday and what it costs, 2026-12-28), "לשלם"
 * (with adding a bonus), "קביעת שכר", and "שולם עד עכשיו" with the bonuses and
 * extras in it.
 */
export function PayrollView({ inMoney, show, payWeek }: { inMoney?: boolean; show?: PayrollShow; /** The week "לשלם" opens at. */ payWeek?: string }) {
  const { data, error, loading, reload } = useStaffJson<PayrollResponse>("/api/staff/payroll");
  const { toast } = useToast();
  const [tab, setTab] = React.useState<Tab>(show === "pay" ? "pay" : "week");
  const [adding, setAdding] = React.useState(false);
  const changed = () => void reload();
  const left = data?.payments?.weeks.reduce((a, w) => a + w.left, 0) ?? 0;

  return (
    <>
      {/* The parts are icons, so the open one is also said in words. */}
      <StaffPageHeader
        title={inMoney ? "כסף" : P.title}
        sub={inMoney && tab !== "pay" ? PARTS.find((x) => x.key === tab)?.label : data ? (left > 0 ? `נשאר לשלם ${ils(left)}` : "הכל שולם") : undefined}
      />
      {inMoney ? (
        // "שכר" inside "כסף" (owner, 2026-12-10): its parts are icons that open next to
        // the "שכר" tab, and go away on "כסף".
        <PageTabs
          tabs={MONEY_TABS}
          active="/staff/payroll"
          extra={PARTS.map(({ key, label, Icon }) => (
            <IconButton
              key={key}
              label={label}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              // The tap area reaches 44px, a little past the 36px circle.
              className={cn(
                "h-9 w-10 before:absolute before:-inset-y-1 before:inset-x-0",
                tab === key ? "bg-white text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
            </IconButton>
          ))}
        />
      ) : (
        <div className="mb-3">
          <Tabs<Tab> tabs={PARTS.map(({ key, label }) => ({ key, label }))} value={tab} onChange={setTab} />
        </div>
      )}
      {data && !data.ready && <Warn className="pb-2.5">{P.notReady}</Warn>}
      {/* Its own request, and always mounted: what was typed there stays while looking at another part. */}
      <div className={tab === "week" ? undefined : "hidden"}>
        <WeekPlanSection active={tab === "week"} onSaved={changed} show={show === "pay" ? undefined : show} />
      </div>
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        {tab === "week" ? null : loading && !data ? (
          <LoadingState />
        ) : error && !data ? (
          <ErrorState message={error} onRetry={changed} />
        ) : data ? (
          tab === "pay" ? (
            <>
              <PaymentsSection data={data} startWeek={payWeek} onChanged={changed} />
              <button
                type="button"
                onClick={() => setAdding(true)}
                disabled={!data.ready}
                className="inline-flex min-h-11 items-center gap-1.5 self-start px-1 text-[15px] disabled:opacity-50"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                בונוס או תוספת
              </button>
              {adding && (
                <EntryForm
                  data={data}
                  onClose={() => setAdding(false)}
                  onSaved={() => {
                    setAdding(false);
                    toast({ title: T.saved, variant: "success" });
                    changed();
                  }}
                />
              )}
            </>
          ) : tab === "rates" ? (
            <RatesSection data={data} onChanged={changed} />
          ) : (
            <>
              <SummarySection data={data} />
              <Fold title="בונוסים ותוספות" summary={data.entries.length > 0 ? `${data.entries.length}` : "אין"}>
                <EntriesSection data={data} onChanged={changed} />
              </Fold>
            </>
          )
        ) : null}
      </div>
    </>
  );
}
