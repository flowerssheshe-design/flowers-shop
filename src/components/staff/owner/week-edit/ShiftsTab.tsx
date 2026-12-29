"use client";

import * as React from "react";
import { Calculator, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { ConfirmDialog, FormError, NativeSelect } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import { SHIFT_TYPE_LABELS } from "@/lib/staff/ops/labels";
import type { ScheduleData, Shift } from "@/lib/staff/ops/types";
import type { WeekBudgetView } from "@/lib/staff/owner/week-edit-parts";
import { addDays } from "@/lib/staff/week";
import { formatILS } from "@/lib/utils";
import { EmptyState, ErrorState, LoadingState, fmtDate, sendJson, useStaffJson } from "../shared";
import { Section } from "./SummaryTab";

const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

/** Shifts and budget of a past week, and "חשב שכר מחדש" for a closed one. */
export function ShiftsTab({ weekStart, closed, onChanged }: { weekStart: string; closed: boolean; onChanged: () => void }) {
  const { toast } = useToast();
  const [dirtyPay, setDirtyPay] = React.useState(false);
  const [askRecompute, setAskRecompute] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const changed = () => {
    if (closed) setDirtyPay(true);
    onChanged();
  };

  async function recompute() {
    setBusy(true);
    try {
      await sendJson(`/api/staff/week/${weekStart}/recompute`, "POST");
      toast({ title: "השכר חושב מחדש מהסידור", variant: "success" });
      setAskRecompute(false);
      setDirtyPay(false);
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {closed && (
        <div className={`rounded-lg border p-3 text-sm ${dirtyPay ? "border-warning/60 bg-warning-soft text-warning-ink" : ""}`}>
          <p>
            {dirtyPay
              ? "שיניתם משמרות או תקציב. השבוע סגור, אז השכר השמור לא משתנה עד שמחשבים אותו מחדש."
              : "השבוע סגור: השכר נשמר בסגירה. אחרי שינוי משמרות או תקציב, חשבו את השכר מחדש."}
          </p>
          <Button className="mt-2 h-11 sm:h-9" variant={dirtyPay ? "default" : "outline"} size="sm" onClick={() => setAskRecompute(true)}>
            <Calculator className="h-4 w-4" aria-hidden="true" />
            חשב שכר מחדש מהסידור
          </Button>
        </div>
      )}
      <ShiftsPart weekStart={weekStart} onChanged={changed} />
      <BudgetPart weekStart={weekStart} onChanged={changed} />
      <ConfirmDialog
        open={askRecompute}
        title="לחשב את השכר של השבוע מחדש?"
        description="השכר של כל עובד יחושב מהמשמרות, מהתקציב ומהתעריפים, ויחליף את הסכומים השמורים (גם סכומים ששיניתם ביד). תשלומים נוספים לא משתנים."
        confirmLabel="חשב מחדש"
        destructive={false}
        busy={busy}
        onConfirm={() => void recompute()}
        onCancel={() => setAskRecompute(false)}
      />
    </div>
  );
}

type ShiftForm = { id: string | null; employee_id: string; work_date: string; start_time: string; end_time: string; shift_type: string; stall_id: string };

function ShiftsPart({ weekStart, onChanged }: { weekStart: string; onChanged: () => void }) {
  const { data, error, loading, reload } = useStaffJson<ScheduleData>(`/api/staff/schedule?week=${weekStart}`);
  const { toast } = useToast();
  const [form, setForm] = React.useState<ShiftForm | null>(null);
  const [confirmDel, setConfirmDel] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data) return null;

  const names = new Map(data.employees.map((e) => [e.id, e.full_name]));
  const stalls = new Map(data.stalls.map((s) => [s.id, s.name]));
  const empty = (): ShiftForm => ({
    id: null,
    employee_id: "",
    work_date: addDays(weekStart, 5),
    start_time: "08:00",
    end_time: "14:00",
    shift_type: "stall",
    stall_id: data.stalls[0]?.id ?? "",
  });
  const fromShift = (s: Shift): ShiftForm => ({
    id: s.id,
    employee_id: s.employee_id,
    work_date: s.work_date,
    start_time: s.start_time.slice(0, 5),
    end_time: s.end_time.slice(0, 5),
    shift_type: s.shift_type,
    stall_id: s.stall_id ?? "",
  });

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast({ title: done, variant: "success" });
      setForm(null);
      setConfirmDel(null);
      setErr(null);
      await reload();
      onChanged();
    } catch (e) {
      const msg = e instanceof Error ? e.message : T.saveError;
      if (form) setErr(msg);
      else toast({ title: msg, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  function save() {
    if (!form) return;
    if (!form.employee_id) return setErr("בחרו עובד.");
    const body = {
      work_date: form.work_date,
      start_time: form.start_time,
      end_time: form.end_time,
      shift_type: form.shift_type,
      stall_id: form.shift_type === "stall" ? form.stall_id || null : null,
      employee_id: form.employee_id,
      notes: null,
    };
    void run(
      () => (form.id ? sendJson(`/api/staff/schedule/${form.id}`, "PATCH", body) : sendJson("/api/staff/schedule", "POST", body)),
      form.id ? "המשמרת עודכנה" : "המשמרת נוספה",
    );
  }

  return (
    <Section title={`משמרות (${data.shifts.length})`}>
      {data.shifts.length === 0 ? (
        <EmptyState title="אין משמרות בשבוע הזה" />
      ) : (
        <ul className="divide-y">
          {data.shifts.map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <span className="block truncate font-medium">{names.get(s.employee_id) ?? "עובד"}</span>
                <span className="text-xs text-muted-foreground">
                  {fmtDate(s.work_date)} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)} ·{" "}
                  {s.shift_type === "stall" ? stalls.get(s.stall_id ?? "") ?? SHIFT_TYPE_LABELS.stall : SHIFT_TYPE_LABELS[s.shift_type] ?? s.shift_type}
                </span>
              </div>
              <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-9 sm:w-9" onClick={() => { setErr(null); setForm(fromShift(s)); }} aria-label="עריכת משמרת">
                <Pencil className="h-4 w-4" />
              </Button>
              {confirmDel === s.id ? (
                <Button size="sm" variant="destructive" className="h-11 sm:h-9" disabled={busy} onClick={() => void run(() => sendJson(`/api/staff/schedule/${s.id}`, "DELETE"), "המשמרת נמחקה")}>
                  בטוח?
                </Button>
              ) : (
                <Button size="icon" variant="ghost" className="h-11 w-11 text-destructive sm:h-9 sm:w-9" onClick={() => setConfirmDel(s.id)} aria-label="מחיקת משמרת">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {form ? (
        <div className="space-y-2 rounded-md bg-muted/40 p-2">
          <p className="text-sm font-medium">{form.id ? "עריכת משמרת" : "משמרת חדשה"}</p>
          <div className="grid grid-cols-2 gap-2">
            <NativeSelect aria-label="עובד" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
              <option value="">בחרו עובד</option>
              {data.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect aria-label="יום" value={form.work_date} onChange={(e) => setForm({ ...form, work_date: e.target.value })}>
              {DAYS.map((d, i) => {
                const date = addDays(weekStart, i);
                return (
                  <option key={date} value={date}>
                    {d} {fmtDate(date)}
                  </option>
                );
              })}
            </NativeSelect>
            <Input aria-label="משעה" className="h-11 md:h-10" type="time" dir="ltr" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
            <Input aria-label="עד שעה" className="h-11 md:h-10" type="time" dir="ltr" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
            <NativeSelect aria-label="סוג משמרת" value={form.shift_type} onChange={(e) => setForm({ ...form, shift_type: e.target.value })}>
              {Object.entries(SHIFT_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
            {form.shift_type === "stall" && (
              <NativeSelect aria-label="דוכן" value={form.stall_id} onChange={(e) => setForm({ ...form, stall_id: e.target.value })}>
                <option value="">בחרו דוכן</option>
                {data.stalls.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </div>
          <FormError message={err} />
          <div className="flex gap-2">
            <Button size="sm" className="h-11 sm:h-9" disabled={busy} onClick={save}>
              {busy ? T.saving : T.save}
            </Button>
            <Button size="sm" variant="outline" className="h-11 sm:h-9" onClick={() => setForm(null)}>
              {T.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" className="h-11 w-full sm:h-10" onClick={() => { setErr(null); setForm(empty()); }}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          הוספת משמרת
        </Button>
      )}
    </Section>
  );
}

function BudgetPart({ weekStart, onChanged }: { weekStart: string; onChanged: () => void }) {
  const url = `/api/staff/week/${weekStart}/budget`;
  const { data, error, loading, reload } = useStaffJson<WeekBudgetView>(url);
  const { toast } = useToast();
  const [amount, setAmount] = React.useState("");
  const [rows, setRows] = React.useState<{ employee_id: string; amount: string }[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!data) return;
    setAmount(data.amount === null ? "" : String(data.amount));
    setRows(data.allocations.map((a) => ({ employee_id: a.employee_id, amount: String(a.amount) })));
  }, [data]);

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data) return null;

  const split = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const budget = amount.trim() === "" ? null : Number(amount);

  async function save() {
    if (budget !== null && (!Number.isFinite(budget) || budget < 0)) return setErr("כתבו תקציב (0 ומעלה), או השאירו ריק.");
    const list = rows.filter((r) => r.employee_id && Number(r.amount) > 0).map((r) => ({ employee_id: r.employee_id, amount: Number(r.amount) }));
    if (list.some((r) => !Number.isFinite(r.amount))) return setErr("סכומי החלוקה צריכים להיות מספרים.");
    setErr(null);
    setBusy(true);
    try {
      await sendJson(url, "PUT", { amount: budget, allocations: list });
      toast({ title: "התקציב נשמר", variant: "success" });
      await reload();
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="תקציב השבוע וחלוקה" hint="מה שלא חולק מהתקציב נספר בשכר בשורה ״תקציב שעוד לא חולק״.">
      <label className="block text-sm">
        תקציב
        <Input className="mt-1 h-11 md:h-10" type="number" inputMode="decimal" min={0} dir="ltr" placeholder="אין תקציב" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="flex items-center gap-2">
            <NativeSelect
              aria-label="עובד"
              value={r.employee_id}
              onChange={(e) => setRows((s) => s.map((x, j) => (j === i ? { ...x, employee_id: e.target.value } : x)))}
            >
              <option value="">בחרו עובד</option>
              {data.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name}
                </option>
              ))}
            </NativeSelect>
            <Input
              aria-label="סכום"
              className="h-11 w-28 shrink-0 md:h-10"
              type="number"
              inputMode="decimal"
              min={0}
              dir="ltr"
              value={r.amount}
              onChange={(e) => setRows((s) => s.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
            />
            <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0 text-destructive sm:h-9 sm:w-9" onClick={() => setRows((s) => s.filter((_, j) => j !== i))} aria-label="הסר מהחלוקה">
              <Trash2 className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="sm" className="h-11 sm:h-9" onClick={() => setRows((s) => [...s, { employee_id: "", amount: "" }])}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        הוספה לחלוקה
      </Button>
      <p className="text-sm text-muted-foreground">
        חולק {formatILS(split)}
        {budget !== null && Number.isFinite(budget) ? ` מתוך ${formatILS(budget)} · נשאר ${formatILS(Math.max(0, budget - split))}` : ""}
      </p>
      <FormError message={err} />
      <Button className="h-11 w-full sm:w-auto" disabled={busy} onClick={() => void save()}>
        {busy ? T.saving : "שמירת התקציב"}
      </Button>
    </Section>
  );
}
