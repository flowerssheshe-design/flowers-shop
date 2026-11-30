"use client";

import * as React from "react";
import Link from "next/link";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { T } from "@/lib/staff/labels";
import { addDays } from "@/lib/staff/week";
import { formatILS } from "@/lib/utils";
import type { Expense } from "@/types";
import { EmptyState, ErrorState, LoadingState, fmtDate, sendJson, useStaffJson } from "../shared";
import { ExpenseFormDialog, categoryLabel, type ExpensePayload } from "../expenses/ExpenseForm";
import { Section } from "./SummaryTab";

const day = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : "");

/** The expenses counted in a past week: one-time ones (add / edit / delete) and the fixed ones (read only). */
export function ExpensesTab({ weekStart, onChanged }: { weekStart: string; onChanged: () => void }) {
  const { data, error, loading, reload } = useStaffJson<{ expenses: Expense[] }>("/api/admin/expenses");
  const { toast } = useToast();
  const [dialog, setDialog] = React.useState<{ open: boolean; editing: Expense | null }>({ open: false, editing: null });
  const [confirmDel, setConfirmDel] = React.useState<string | null>(null);
  const weekEnd = addDays(weekStart, 6);

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data) return null;

  // Same rule as the money pages: a one-time expense in its own week, a fixed one every week from its start while active.
  const oneTime = data.expenses.filter((e) => e.expense_type !== "recurring" && day(e.expense_date) >= weekStart && day(e.expense_date) <= weekEnd);
  const fixed = data.expenses.filter((e) => {
    if (e.expense_type !== "recurring" || e.is_active === false) return false;
    const start = day(e.expense_date ?? e.creation_date ?? e.created_at);
    return Boolean(start) && start < addDays(weekStart, 7);
  });
  const total = [...oneTime, ...fixed].reduce((s, e) => s + (Number(e.amount) || 0), 0);

  async function submit(payload: ExpensePayload) {
    const editing = dialog.editing;
    await sendJson(editing ? `/api/admin/expenses/${editing.id}` : "/api/admin/expenses", editing ? "PUT" : "POST", payload);
    setDialog({ open: false, editing: null });
    toast({ title: editing ? "ההוצאה עודכנה" : "ההוצאה נוספה", variant: "success" });
    await reload();
    onChanged();
  }

  async function remove(e: Expense) {
    try {
      await sendJson(`/api/admin/expenses/${e.id}`, "DELETE");
      toast({ title: "ההוצאה נמחקה", variant: "success" });
      setConfirmDel(null);
      await reload();
      onChanged();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : T.saveError, variant: "error" });
    }
  }

  return (
    <div className="space-y-4">
      <Section title={`הוצאות חד-פעמיות בשבוע (${formatILS(oneTime.reduce((s, e) => s + Number(e.amount), 0))})`}>
        {oneTime.length === 0 ? (
          <EmptyState title="אין הוצאות חד-פעמיות בשבוע הזה" />
        ) : (
          <ul className="divide-y">
            {oneTime.map((e) => (
              <li key={e.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1 text-sm">
                  <span className="block truncate font-medium">{e.description}</span>
                  <span className="text-xs text-muted-foreground">
                    {categoryLabel(e.category)} · {fmtDate(day(e.expense_date))}
                  </span>
                </div>
                <span className="shrink-0 font-bold tabular-nums">{formatILS(e.amount)}</span>
                <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-9 sm:w-9" onClick={() => setDialog({ open: true, editing: e })} aria-label={`עריכת ${e.description}`}>
                  <Pencil className="h-4 w-4" />
                </Button>
                {confirmDel === e.id ? (
                  <Button size="sm" variant="destructive" className="h-11 sm:h-9" onClick={() => void remove(e)}>
                    בטוח?
                  </Button>
                ) : (
                  <Button size="icon" variant="ghost" className="h-11 w-11 text-destructive sm:h-9 sm:w-9" onClick={() => setConfirmDel(e.id)} aria-label={`מחיקת ${e.description}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" className="h-11 w-full sm:h-10" onClick={() => setDialog({ open: true, editing: null })}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          הוספת הוצאה לשבוע
        </Button>
      </Section>

      <Section
        title={`הוצאות קבועות שנספרו בשבוע (${formatILS(fixed.reduce((s, e) => s + Number(e.amount), 0))})`}
        hint="הוצאה קבועה נספרת בכל שבוע, לכן משנים אותה בדף ההוצאות (השינוי חל על כל השבועות). כדי לתקן רק את השבוע הזה, השתמשו ב״תיקונים ידניים״ בלשונית הסיכום."
      >
        {fixed.length === 0 ? (
          <p className="text-sm text-muted-foreground">אין הוצאות קבועות.</p>
        ) : (
          <ul className="divide-y text-sm">
            {fixed.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">
                  {e.description} <span className="text-xs text-muted-foreground">· {categoryLabel(e.category)}</span>
                </span>
                <span className="shrink-0 tabular-nums">{formatILS(e.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/staff/expenses" className="text-sm font-medium text-primary underline">
          לדף ההוצאות
        </Link>
      </Section>

      <p className="text-sm text-muted-foreground">סה״כ הוצאות בשבוע (בלי תיקונים ידניים): {formatILS(total)}</p>

      <ExpenseFormDialog
        open={dialog.open}
        editing={dialog.editing}
        defaultDate={weekStart}
        onClose={() => setDialog({ open: false, editing: null })}
        onSubmit={submit}
      />
    </div>
  );
}
