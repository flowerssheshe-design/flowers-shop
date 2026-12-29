"use client";

import { FoldRow, PartLine, shekels } from "@/components/staff/owner/payroll/FlowParts";
import { Some } from "@/components/staff/ui/Some";
import { staffing } from "@/lib/staff/owner/week-now";
import type { WeekPlan } from "@/lib/staff/owner/week-plan-types";
import { viewPlan, weekPlanTotal } from "@/lib/staff/owner/week-plan-view";
import { More } from "./WeekRecap";

/** Who works on Friday: empty places first, then everyone, and what they cost. */
export function TeamRow({ plan, error, open, onToggle }: { plan: WeekPlan | null; error: string | null; open: boolean; onToggle: () => void }) {
  if (!plan) return <FoldRow title="עובדים" end={error ? "לא נטען" : "…"} />;
  const { places, filled, missing } = staffing(plan);
  const here = viewPlan(plan, {}, false).slots.filter((s) => s.employeeId);
  return (
    <FoldRow title="עובדים" end={filled === places ? <span className="text-success">{places} שובצו ✓</span> : `שובצו ${filled} מתוך ${places}`} open={open} onToggle={onToggle}>
      <Some list={missing} row={(s) => <PartLine key={s.slot.key} name={<span className="text-attention-ink">{s.slot.label}</span>} amount="חסר" />} />
      <Some
        list={here}
        row={(s) => (
          <PartLine
            key={s.slot.key}
            name={
              <>
                {s.slot.label} <span className="text-muted-foreground">· {s.person?.name ?? "עובד לא פעיל"}</span>
              </>
            }
            amount={shekels(s.amount)}
          />
        )}
      />
      <PartLine name={<b className="font-medium">שכר לשישי</b>} amount={shekels(weekPlanTotal(plan))} />
      <More href="/staff/payroll">לשיבוץ</More>
    </FoldRow>
  );
}
