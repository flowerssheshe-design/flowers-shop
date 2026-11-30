"use client";

import * as React from "react";
import { Lock, PencilLine, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { ConfirmDialog } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import type { MoneyWeek } from "@/lib/staff/owner/money";
import { fmtWeek, sendJson } from "../shared";

export type WeekAction = "reopen" | "close" | "remove" | "restore";
type Ask = (weekStart: string, weekEnd: string, action: WeekAction) => void;

const CONFIRM: Record<WeekAction, { title: string; description: string; label: string; done: string; destructive: boolean }> = {
  reopen: {
    title: "לפתוח את השבוע לעריכה?",
    description:
      "השבוע יחזור להיות פתוח: אפשר לשנות בו משמרות, תקציב ושכר כמו בשבוע רגיל, והשכר יחושב מחדש מהסידור. כשמסיימים לוחצים \"סגור שוב\" והשבוע נשמר עם הנתונים המעודכנים.",
    label: "פתח לעריכה",
    done: "השבוע פתוח לעריכה",
    destructive: false,
  },
  close: {
    title: "לסגור את השבוע שוב?",
    description: "השבוע ייסגר וייכנס לארכיון עם הנתונים של עכשיו. המלאי לא מתאפס.",
    label: "סגור שוב",
    done: "השבוע נסגר ונשמר",
    destructive: false,
  },
  remove: {
    title: "למחוק את השבוע מהכסף?",
    description:
      "השבוע לא ייספר יותר בדף הכסף ובסיכומים (הכנסות, הוצאות, שכר). ההזמנות של הלקוחות, המשמרות והתשלומים לעובדים לא נמחקים, ואפשר להחזיר את השבוע בכל רגע.",
    label: "מחק מהכסף",
    done: "השבוע נמחק מהכסף",
    destructive: true,
  },
  restore: {
    title: "להחזיר את השבוע לכסף?",
    description: "השבוע ייספר שוב בדף הכסף ובסיכומים.",
    label: "החזר",
    done: "השבוע חזר לכסף",
    destructive: false,
  },
};

/** One week action behind a confirm dialog. Render `dialog` once; call `ask` from the buttons. */
export function useWeekAction(onChanged: () => void): { ask: Ask; dialog: React.ReactNode } {
  const [pending, setPending] = React.useState<{ weekStart: string; weekEnd: string; action: WeekAction } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  async function run() {
    if (!pending) return;
    setBusy(true);
    try {
      await sendJson(`/api/staff/week/${pending.weekStart}`, "PATCH", { action: pending.action });
      toast({ title: CONFIRM[pending.action].done, variant: "success" });
      setPending(null);
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const c = pending ? CONFIRM[pending.action] : null;
  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      title={c && pending ? `${c.title} (${fmtWeek(pending.weekStart, pending.weekEnd)})` : ""}
      description={c?.description}
      confirmLabel={c?.label ?? ""}
      destructive={c?.destructive ?? false}
      busy={busy}
      onConfirm={() => void run()}
      onCancel={() => setPending(null)}
    />
  );
  return { ask: (weekStart, weekEnd, action) => setPending({ weekStart, weekEnd, action }), dialog };
}

/** The buttons of one past week: edit (opens the edit window), close again, and delete from the money pages. */
export function WeekActionButtons({ week, ask, onEdit }: { week: MoneyWeek; ask: Ask; onEdit: () => void }) {
  if (week.isCurrent) return null;
  const btn = "h-11 px-2 text-xs sm:h-9";
  return (
    <div className="flex flex-wrap gap-1">
      <Button variant="outline" size="sm" className={btn} onClick={onEdit}>
        <PencilLine className="h-4 w-4" aria-hidden="true" />
        ערוך
      </Button>
      {week.reopened && (
        <Button size="sm" className={btn} onClick={() => ask(week.weekStart, week.weekEnd, "close")}>
          <Lock className="h-4 w-4" aria-hidden="true" />
          סגור שוב
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        className={`${btn} text-destructive hover:bg-destructive/10 hover:text-destructive`}
        onClick={() => ask(week.weekStart, week.weekEnd, "remove")}
        aria-label={`מחק מהכסף: ${fmtWeek(week.weekStart, week.weekEnd)}`}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        מחק
      </Button>
    </div>
  );
}

/** Weeks removed from the money pages, each with "החזר". */
export function RemovedWeeks({ weeks, ask }: { weeks: { weekStart: string; weekEnd: string }[]; ask: Ask }) {
  if (weeks.length === 0) return null;
  return (
    <div className="mt-3 rounded-lg border border-dashed p-3 text-sm">
      <p className="mb-2 text-muted-foreground">שבועות שנמחקו מהכסף (לא נספרים):</p>
      <ul className="flex flex-wrap gap-2">
        {weeks.map((w) => (
          <li key={w.weekStart} className="flex items-center gap-1 rounded-md bg-muted/50 ps-2">
            <span>{fmtWeek(w.weekStart, w.weekEnd)}</span>
            <Button variant="ghost" size="sm" className="h-11 px-2 text-xs sm:h-8" onClick={() => ask(w.weekStart, w.weekEnd, "restore")}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              החזר
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
