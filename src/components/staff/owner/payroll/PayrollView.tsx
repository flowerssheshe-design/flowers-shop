"use client";

import * as React from "react";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { ErrorState, LoadingState, Tabs, useStaffJson } from "@/components/staff/owner/shared";
import { Fold, Warn } from "@/components/staff/ui/kit";
import { IconButton } from "@/components/staff/ui/IconButton";
import { ChartPie, HandCoins, Pencil } from "lucide-react";
import { MONEY_TABS, PageTabs } from "@/components/staff/ui/PageTabs";
import { useToast } from "@/components/ui/toaster";
import { T } from "@/lib/staff/labels";
import { formatILS } from "@/lib/utils";
import type { PayrollResponse } from "@/lib/staff/owner/pay-summary";
import { P } from "./labels";
import { RatesSection } from "./RatesSection";
import { EntriesSection, EntryForm } from "./EntriesSection";
import { SummarySection } from "./SummarySection";
import { PaymentsSection } from "./PaymentsSection";

type Tab = "pay" | "rates" | "paid";

/**
 * The pay page (/staff/payroll), owners only (owner, 2026-12-09): three tabs.
 * "לשלם" (with adding a bonus), "קביעת שכר", and "שולם עד עכשיו" with the
 * bonuses and extras in it.
 */
export function PayrollView({ inMoney }: { inMoney?: boolean }) {
  const { data, error, loading, reload } = useStaffJson<PayrollResponse>("/api/staff/payroll");
  const { toast } = useToast();
  const [tab, setTab] = React.useState<Tab>("pay");
  const [adding, setAdding] = React.useState(false);
  const changed = () => void reload();
  const left = data?.payments?.weeks.reduce((a, w) => a + w.left, 0) ?? 0;

  return (
    <div className="flex flex-col gap-2.5">
      <StaffPageHeader title={inMoney ? "כסף" : P.title} sub={data ? (left > 0 ? `נשאר לשלם ${formatILS(left)}` : "הכל שולם") : undefined} />
      {inMoney ? (
        // "שכר" inside "כסף" (owner, 2026-12-10): its three parts are icons that open next to
        // the "שכר" tab, and go away on "כסף".
        <PageTabs
          tabs={MONEY_TABS}
          active="/staff/payroll"
          extra={(
            [
              ["pay", "לשלם", HandCoins],
              ["rates", "קביעת שכר", Pencil],
              ["paid", "שולם עד עכשיו", ChartPie],
            ] as const
          ).map(([key, label, Icon]) => (
            <IconButton
              key={key}
              label={label}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className={tab === key ? "h-9 w-9 bg-white text-[#1E2934] shadow-sm" : "h-9 w-9 text-muted-foreground hover:text-[#1E2934]"}
            >
              <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
            </IconButton>
          ))}
        />
      ) : (
        <Tabs<Tab>
          tabs={[
            { key: "pay", label: "לשלם" },
            { key: "rates", label: "קביעת שכר" },
            { key: "paid", label: "שולם עד עכשיו" },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}
      {data && !data.ready && <Warn>{P.notReady}</Warn>}
      {loading && !data ? (
        <LoadingState />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={changed} />
      ) : data ? (
        tab === "pay" ? (
          <>
            <PaymentsSection data={data} onChanged={changed} />
            <button
              type="button"
              onClick={() => setAdding(true)}
              disabled={!data.ready}
              className="min-h-11 rounded-xl border border-dashed border-border text-[15px]"
            >
              + הוספת בונוס או תוספת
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
  );
}
