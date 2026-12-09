"use client";

import * as React from "react";
import { Check, Trash2, X } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { fmtDate, fmtDateTime, sendJson } from "@/components/staff/owner/shared";
import { Box, Btn, Muted, Pill, Warn } from "@/components/staff/ui/kit";
import { T } from "@/lib/staff/labels";
import { cn, formatILS } from "@/lib/utils";
import type { PayrollResponse } from "@/lib/staff/owner/pay-summary";
import type { DuePerson, DueWeek } from "@/lib/staff/owner/payments";

/**
 * "תשלומים": how much to pay each employee per week (what it is made of),
 * adding one-off items, and "שולם". On top: paid in the last 30 days, ever,
 * and what is still owed.
 */
export function PaymentsSection({ data, onChanged }: { data: PayrollResponse; onChanged: () => void }) {
  const view = data.payments;
  const [weekStart, setWeekStart] = React.useState<string | null>(null);

  if (!view) return <Warn>כדי לרשום תשלומים צריך להריץ את מיגרציה 046.</Warn>;
  const week = view.weeks.find((w) => w.weekStart === weekStart) ?? view.weeks.find((w) => w.left > 0) ?? view.weeks[0] ?? null;

  return (
    <Box className="py-2">
      <div className="pb-1">
        <b className="font-medium">לשלם</b>
        {view.weeks.length > 0 && (
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label="שבוע">
            {view.weeks.map((w) => {
              const on = week?.weekStart === w.weekStart;
              return (
                <button key={w.weekStart} type="button" role="tab" aria-selected={on} onClick={() => setWeekStart(w.weekStart)} className="inline-flex min-h-11 shrink-0 items-center">
                  <Pill tone={on ? "ink" : "grey"} className="min-h-8 px-3 text-sm">
                    {w.isCurrent ? "השבוע" : fmtDate(w.weekStart)}
                    {w.left > 0 && ` · ${formatILS(w.left)}`}
                  </Pill>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {week ? <WeekPayments week={week} onChanged={onChanged} /> : <Muted className="py-2">אין שכר לשלם</Muted>}
    </Box>
  );
}

function WeekPayments({ week, onChanged }: { week: DueWeek; onChanged: () => void }) {
  return (
    <div>
      {week.isCurrent && <Muted className="pb-1">השבוע עוד לא נגמר: הסכום יכול לגדול.</Muted>}
      {week.people.length === 0 ? (
        <Muted className="py-2">אין שכר בשבוע הזה</Muted>
      ) : (
        week.people.map((p) => <PersonCard key={p.employee_id} weekStart={week.weekStart} person={p} onChanged={onChanged} />)
      )}
    </div>
  );
}

function PersonCard({ weekStart, person, onChanged }: { weekStart: string; person: DuePerson; onChanged: () => void }) {
  const { toast } = useToast();
  const [amount, setAmount] = React.useState(person.left > 0 ? String(person.left) : "");
  const [busy, setBusy] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [desc, setDesc] = React.useState("");
  const [extra, setExtra] = React.useState("");

  React.useEffect(() => setAmount(person.left > 0 ? String(person.left) : ""), [person.left]);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast({ title: done, variant: "success" });
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const pay = () => {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) {
      toast({ title: "כתבו סכום גדול מ-0", variant: "error" });
      return;
    }
    void run(
      () => sendJson("/api/staff/payroll/payments", "POST", { employee_id: person.employee_id, week_start: weekStart, amount: n }),
      `נרשם: שולם ${formatILS(n)} ל${person.full_name}`,
    );
  };

  const addItem = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(extra);
    if (desc.trim().length < 2 || !Number.isFinite(n) || n <= 0) {
      toast({ title: "כתבו על מה ההוספה וסכום גדול מ-0", variant: "error" });
      return;
    }
    void run(async () => {
      await sendJson("/api/staff/payroll/entries", "POST", { employee_id: person.employee_id, week_start: weekStart, amount: n, description: desc.trim() });
      setDesc("");
      setExtra("");
      setAdding(false);
    }, "נוסף לשכר של השבוע");
  };

  const [open, setOpen] = React.useState(false);
  const last = person.payments[person.payments.length - 1];
  const done = person.left === 0 && person.due > 0;

  return (
    <div className="border-t border-[#ECE8DE] first:border-t-0">
      {/* One line: name, then the amount to pay (editable) and "שולם"; paid → "ביטול". */}
      <div className="flex min-h-12 items-center gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 text-start">
          <span className="truncate">{person.full_name}</span>
          <span aria-hidden="true" className={cn("text-muted-foreground transition-transform", open && "rotate-180")}>
            ⌄
          </span>
        </button>
        {done ? (
          <>
            <Muted>שולם {formatILS(person.paid)} ✓</Muted>
            {last && (
              <Btn
                tone="outline"
                small
                disabled={busy}
                onClick={() =>
                  window.confirm(`לבטל את התשלום של ${formatILS(last.amount)}?`) &&
                  void run(() => sendJson(`/api/staff/payroll/payments/${last.id}`, "DELETE"), "התשלום בוטל")
                }
              >
                ביטול
              </Btn>
            )}
          </>
        ) : (
          <>
            <span className="flex items-center gap-1">
              ₪
              <input
                type="number"
                inputMode="decimal"
                min={0}
                dir="ltr"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && pay()}
                aria-label={`סכום לתשלום ל${person.full_name}`}
                className="h-10 w-20 rounded-lg border border-border bg-white text-center tabular-nums"
              />
            </span>
            <Btn small disabled={busy || !(Number(amount) > 0)} onClick={pay}>
              שולם
            </Btn>
          </>
        )}
      </div>

      {open && (
        <div className="pb-2 ps-1 text-sm">
          {person.parts.map((part, i) => (
            <div key={i} className="flex min-h-9 items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                {/* ✓ = paid this week, ✗ = skipped this week only. */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={!part.excluded}
                  aria-label={`${part.excluded ? "להחזיר" : "לא לשלם השבוע"}: ${part.label}`}
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        sendJson("/api/staff/payroll/exclusions", "PUT", {
                          employee_id: person.employee_id,
                          week_start: weekStart,
                          part: part.key,
                          excluded: !part.excluded,
                        }),
                      part.excluded ? `${part.label}: חזר לתשלום` : `${part.label}: לא ישולם השבוע`,
                    )
                  }
                  className={cn(
                    "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border",
                    part.excluded ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-primary/40 bg-primary/10 text-primary",
                  )}
                >
                  {part.excluded ? <X className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                </button>
                <span className={cn("min-w-0 truncate", part.excluded && "text-muted-foreground line-through")}>{part.label}</span>
              </span>
              <span className={cn("flex shrink-0 items-center gap-1 tabular-nums", part.excluded && "text-muted-foreground line-through")}>
                {formatILS(part.amount)}
                {part.entryId && (
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground hover:text-destructive"
                    aria-label={`מחיקת ${part.label}`}
                    disabled={busy}
                    onClick={() =>
                      window.confirm(`למחוק את "${part.label}"?`) &&
                      void run(() => sendJson(`/api/staff/payroll/entries/${part.entryId}`, "DELETE"), "השורה נמחקה")
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </span>
            </div>
          ))}
          <div className="flex justify-between gap-2 border-t border-[#ECE8DE] pt-1 font-medium">
            <span>סה״כ לשבוע</span>
            <span className="tabular-nums">{formatILS(person.due)}</span>
          </div>
          {person.payments.map((pay) => (
            <div key={pay.id} className="flex min-h-9 items-center justify-between gap-2 text-muted-foreground">
              <span>
                שולם {formatILS(pay.amount)} · {fmtDateTime(pay.paid_at)}
              </span>
              <button
                type="button"
                className="min-h-9 underline underline-offset-2"
                disabled={busy}
                onClick={() =>
                  window.confirm(`לבטל את התשלום של ${formatILS(pay.amount)}?`) &&
                  void run(() => sendJson(`/api/staff/payroll/payments/${pay.id}`, "DELETE"), "התשלום בוטל")
                }
              >
                ביטול
              </button>
            </div>
          ))}
          {adding ? (
            <form onSubmit={addItem} className="mt-1 flex items-center gap-2">
              <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="על מה? שעה נוספת" aria-label="על מה" className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-white px-2" />
              <input type="number" inputMode="decimal" min={0} dir="ltr" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="₪" aria-label="סכום" className="h-10 w-20 rounded-lg border border-border bg-white text-center" />
              <Btn small type="submit" disabled={busy}>
                הוסף
              </Btn>
            </form>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className="mt-1 min-h-9 text-sm underline underline-offset-2">
              + בונוס או שעה נוספת
            </button>
          )}
        </div>
      )}
    </div>
  );
}
