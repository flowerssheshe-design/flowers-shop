"use client";

// The ops manager's tasks as one line of "השבוע" (owner, 2026-12-30): how many
// were done; open, the owner sees each and adds or takes off one.

import * as React from "react";
import { FoldRow } from "@/components/staff/owner/payroll/FlowParts";
import { WeekTasks, useWeekTasks } from "@/components/staff/owner/payroll/WeekTasks";

export function TasksRow({ week, readOnly = false, open, onToggle }: { week: string; readOnly?: boolean; open: boolean; onToggle: () => void }) {
  const source = useWeekTasks(week);
  const tasks = source.data?.week === week ? source.data.tasks : null;
  const done = tasks?.filter((t) => t.done).length ?? 0;
  if (readOnly && (!tasks || tasks.length === 0)) return null;
  return (
    <FoldRow
      title="משימות מנהל התפעול"
      end={!tasks ? "…" : tasks.length === 0 ? "אין" : done === tasks.length ? <span className="text-success">{done} בוצעו ✓</span> : `${done} מתוך ${tasks.length}`}
      open={open}
      onToggle={onToggle}
    >
      <WeekTasks week={week} readOnly={readOnly} source={source} bare />
    </FoldRow>
  );
}
