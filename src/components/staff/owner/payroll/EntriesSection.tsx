"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { fmtDate, sendJson } from "@/components/staff/owner/shared";
import { Muted } from "@/components/staff/ui/kit";
import { ConfirmDialog, Field, FormError, FormSheet, NativeSelect } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import { addDays } from "@/lib/staff/week";
import { formatILS } from "@/lib/utils";
import type { PayrollEntryView, PayrollResponse } from "@/lib/staff/owner/pay-summary";
import { P } from "./labels";

export function EntriesSection({ data, onChanged }: { data: PayrollResponse; onChanged: () => void }) {
  const [adding, setAdding] = React.useState(false);
  const [toDelete, setToDelete] = React.useState<PayrollEntryView | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const { toast } = useToast();

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await sendJson(`/api/staff/payroll/entries/${toDelete.id}`, "DELETE");
      toast({ title: "התשלום נמחק", variant: "success" });
      setToDelete(null);
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      {data.entries.length === 0 && <Muted className="py-2">{P.noEntries}</Muted>}
      {data.entries.map((x) => (
        <div key={x.id} className="flex min-h-12 items-center justify-between gap-2 border-t border-[#ECE8DE] first:border-t-0">
          <span className="min-w-0">
            <span className="block truncate">
              {x.employee_name ?? x.payee_name ?? P.noEmployee} <span className="text-sm text-muted-foreground">· {x.description}</span>
            </span>
            <span className="block text-xs text-muted-foreground">שבוע {fmtDate(x.week_start)}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <b className="font-medium tabular-nums">{formatILS(x.amount)}</b>
            <button
              type="button"
              className="inline-flex h-11 w-9 items-center justify-center text-muted-foreground hover:text-destructive"
              onClick={() => setToDelete(x)}
              aria-label={`${P.deleteEntry}: ${x.description}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
        </div>
      ))}

      {adding && (
        <EntryForm
          data={data}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            toast({ title: T.saved, variant: "success" });
            onChanged();
          }}
        />
      )}
      <ConfirmDialog
        open={toDelete !== null}
        title={toDelete ? `${P.deleteEntry}: ${toDelete.description} (${formatILS(toDelete.amount)})?` : P.deleteEntry}
        description={P.deleteEntryConfirm}
        confirmLabel={T.delete}
        busy={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}

export function EntryForm({ data, onClose, onSaved }: { data: PayrollResponse; onClose: () => void; onSaved: () => void }) {
  const weeks = React.useMemo(
    () => Array.from({ length: 12 }, (_, i) => addDays(data.week.weekStart, -7 * i)),
    [data.week.weekStart],
  );
  const [employeeId, setEmployeeId] = React.useState("");
  /** Someone without an account: paid by name only. */
  const NO_ACCOUNT = "__name__";
  const [payeeName, setPayeeName] = React.useState("");
  const [week, setWeek] = React.useState(weeks[0]);
  const [amount, setAmount] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setErr(null);
    if (!employeeId) return setErr("בחרו עובד, או \"מישהו בלי חשבון\".");
    const byName = employeeId === NO_ACCOUNT;
    if (byName && payeeName.trim().length < 2) return setErr("כתבו את השם של מי שמקבל את התשלום.");
    const n = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(n) || n <= 0) return setErr("כתבו סכום גדול מ-0.");
    if (description.trim().length < 2) return setErr("כתבו על מה התשלום (לפחות 2 תווים).");
    setBusy(true);
    try {
      await sendJson("/api/staff/payroll/entries", "POST", {
        employee_id: byName ? null : employeeId,
        payee_name: byName ? payeeName.trim() : null,
        week_start: week,
        amount: n,
        description: description.trim(),
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormSheet
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={P.addEntry}
      footer={
        <>
          <Button variant="outline" className="h-11 sm:h-10" onClick={onClose} disabled={busy}>
            {T.cancel}
          </Button>
          <Button className="h-11 sm:h-10" type="submit" form="entry-form" disabled={busy}>
            {busy ? T.saving : T.save}
          </Button>
        </>
      }
    >
      <form id="entry-form" onSubmit={submit} className="space-y-4">
        <Field label={P.entryEmployee} htmlFor="entry-employee">
          <NativeSelect id="entry-employee" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">בחרו עובד</option>
            {data.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.full_name}
              </option>
            ))}
            <option value={NO_ACCOUNT}>מישהו בלי חשבון (רק שם)</option>
          </NativeSelect>
        </Field>
        {employeeId === NO_ACCOUNT && (
          <Field label="שם" htmlFor="entry-payee" hint="למשל: עובד מזדמן בדוכן. התשלום נספר בשכר של השבוע.">
            <Input
              id="entry-payee"
              className="h-11 md:h-10"
              maxLength={80}
              value={payeeName}
              onChange={(e) => setPayeeName(e.target.value)}
              autoFocus
            />
          </Field>
        )}
        <Field label={P.entryWeek} htmlFor="entry-week">
          <NativeSelect id="entry-week" value={week} onChange={(e) => setWeek(e.target.value)}>
            {weeks.map((w, i) => (
              <option key={w} value={w}>
                {i === 0 ? `${T.thisWeek} · ` : ""}
                {fmtDate(w)}–{fmtDate(addDays(w, 6), true)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={P.entryAmount} htmlFor="entry-amount">
          <Input
            id="entry-amount"
            className="h-11 md:h-10"
            type="number"
            inputMode="decimal"
            min={0}
            step="1"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label={P.entryDescription} htmlFor="entry-description" hint="למשל: בונוס על חג, תוספת על שעות נוספות">
          <Input
            id="entry-description"
            className="h-11 md:h-10"
            maxLength={200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <FormError message={err} />
      </form>
    </FormSheet>
  );
}
