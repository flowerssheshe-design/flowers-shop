"use client";

// What this Friday is worth, when it is paid and how (owner, 2026-12-28): one
// number, one date, and three choices that save by themselves.

import * as React from "react";
import { PartLine } from "@/components/staff/owner/payroll/FlowParts";
import { SaveNote, useAutosave } from "@/components/staff/ui/autosave";
import { Box, Segmented, ils } from "@/components/staff/ui/kit";
import { PAYOUT_LABELS, PAYOUT_NOTE_MAX, type Payout, type PayoutMethod } from "@/lib/staff/payout";
import { api } from "@/lib/staff/work/client";
import { addDays } from "@/lib/staff/week";

export type FridayPay = {
  /** The Sunday of the calendar week. */
  weekStart: string;
  /** Shifts, by their hours in the plan. */
  work: number;
  responsibility: number;
  extras: number;
  /** Whether there is anything to work this week. */
  hasShift: boolean;
  /** Already paid for this week. */
  paid: number;
};

const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

export function MyPayCard({ pay, link, payout, demo = false, onSaved }: { pay: FridayPay; link: number; payout: Payout | null; demo?: boolean; onSaved?: () => void }) {
  const total = Math.round((pay.work + pay.responsibility + pay.extras + link) * 100) / 100;
  const paid = pay.paid > 0;
  const parts = [
    { name: "עבודה בשישי", amount: pay.work },
    { name: "על התפקיד", amount: pay.responsibility },
    { name: "תוספות", amount: pay.extras },
    { name: "הזמנות מהקישור", amount: link },
  ].filter((p) => p.amount !== 0);

  return (
    <Box className="py-3">
      <section aria-label="השכר שלי לשישי">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-sm text-muted-foreground">
              {paid ? "השכר" : "משכורת משוערת"} · שישי {dayMonth(addDays(pay.weekStart, 5))}
            </div>
            <div className="text-[2rem] font-medium leading-10 tabular-nums">
              <bdi dir="ltr">{ils(paid ? pay.paid : total)}</bdi>
            </div>
          </div>
          <span className={`mb-1.5 rounded-full px-3 py-1.5 text-sm font-medium ${paid ? "bg-success-soft text-success" : "bg-secondary"}`}>
            {paid ? "שולם ✓" : `תשלום במוצ״ש ${dayMonth(addDays(pay.weekStart, 6))}`}
          </span>
        </div>
        {!paid && pay.hasShift && pay.work === 0 && <p className="text-sm text-muted-foreground">השכר על המשמרת עוד לא נקבע</p>}
        {!paid && !pay.hasShift && total === 0 && <p className="text-sm text-muted-foreground">עוד אין משמרת או הזמנות לשישי הזה</p>}
        {!paid && parts.length > 1 && (
          <div className="mt-1 [&>div]:pe-0">
            {parts.map((p) => (
              <PartLine key={p.name} name={p.name} amount={ils(p.amount)} />
            ))}
          </div>
        )}
      </section>
      {payout && <PayoutChoice payout={payout} demo={demo} onSaved={onSaved} />}
    </Box>
  );
}

function PayoutChoice({ payout, demo, onSaved }: { payout: Payout; demo: boolean; onSaved?: () => void }) {
  const field = useAutosave<Payout>({
    value: payout,
    save: (v) => (demo ? Promise.resolve() : api("/api/staff/me/payout", { method: "PUT", json: v })),
    onSaved: demo ? undefined : onSaved,
  });
  const { method, note } = field.value;
  return (
    <section aria-label="איך לשלם לי" className="mt-3 border-t border-line pt-3">
      <div className="mb-1.5 flex min-h-5 items-center justify-between gap-2 text-sm">
        <span className="font-medium">איך לשלם לי?</span>
        <SaveNote field={field} />
      </div>
      <Segmented<PayoutMethod | "">
        label="איך לשלם לי"
        value={method ?? ""}
        onChange={(k) => k && k !== method && field.set({ method: k, note: null }, true)}
        options={(["bit", "cash", "other"] as const).map((k) => ({ key: k, label: PAYOUT_LABELS[k] }))}
      />
      {method === "other" && (
        <input
          value={note ?? ""}
          onChange={(e) => field.set({ method: "other", note: e.target.value || null })}
          onBlur={field.leave}
          maxLength={PAYOUT_NOTE_MAX}
          placeholder="איך? למשל פייבוקס"
          aria-label="איך לשלם לי, במילים"
          className="mt-1 min-h-11 w-full border-b border-line bg-transparent text-base outline-none placeholder:text-muted-foreground focus:border-primary"
        />
      )}
    </section>
  );
}
