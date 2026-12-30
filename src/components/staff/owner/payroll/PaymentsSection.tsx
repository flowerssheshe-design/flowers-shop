"use client";

import * as React from "react";
import { ArrowLeftRight, Check, CircleCheck, Copy, Plus, Trash2, Undo2, X } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { fmtDate, fmtDateTime, sendJson } from "@/components/staff/owner/shared";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Box, Btn, Muted, Pill, Warn } from "@/components/staff/ui/kit";
import { T } from "@/lib/staff/labels";
import { cn } from "@/lib/utils";
import { copyText } from "@/lib/copy-text";
import { payoutText } from "@/lib/staff/payout";
import type { PayrollResponse } from "@/lib/staff/owner/pay-summary";
import { ordersPartLabel, type DuePerson, type DueWeek } from "@/lib/staff/owner/payments";
import { FoldRow, Head, Lead, SOFT_FIELD, shekels } from "./FlowParts";

/**
 * "לשלם": a week, how much is left to pay in it, and a row per person with
 * "שולם". A row opens to what the pay is made of, another amount, one-off
 * items and moving money.
 */
export function PaymentsSection({ data, startWeek, onChanged }: { data: PayrollResponse; /** Open at this week, when it is in the list. */ startWeek?: string; onChanged: () => void }) {
  const view = data.payments;
  const people = data.employees.map((e) => ({ id: e.id, name: e.full_name, payout: e.payout ?? null }));
  // The first week with something to pay. It stays after the last person in it is paid, so the undo is still there.
  const [weekStart, setWeekStart] = React.useState<string | null>(() => (view?.weeks.find((w) => w.weekStart === startWeek) ?? view?.weeks.find((w) => w.left > 0))?.weekStart ?? null);

  if (!view) return <Warn>כדי לרשום תשלומים צריך להריץ את מיגרציה 046.</Warn>;
  const week = view.weeks.find((w) => w.weekStart === weekStart) ?? view.weeks.find((w) => w.left > 0) ?? view.weeks[0] ?? null;

  if (!week) return <Muted className="py-6 text-center">אין שכר לשלם</Muted>;

  return (
    <div className="flex flex-col gap-3">
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 lg:mx-0 lg:px-0" role="tablist" aria-label="שבוע">
        {view.weeks.map((w) => {
          const on = week.weekStart === w.weekStart;
          return (
            <button key={w.weekStart} type="button" role="tab" aria-selected={on} onClick={() => setWeekStart(w.weekStart)} className="inline-flex min-h-11 shrink-0 items-center">
              <Pill tone={on ? "ink" : "grey"} className="min-h-8 px-3 text-sm">
                {w.isCurrent ? "השבוע" : fmtDate(w.weekStart)}
                {w.left > 0 && ` · ${shekels(w.left)}`}
              </Pill>
            </button>
          );
        })}
      </div>
      <WeekPayments key={week.weekStart} week={week} people={people} onChanged={onChanged} />
    </div>
  );
}

type Person = { id: string; name: string; payout: PayrollResponse["employees"][number]["payout"] };

function WeekPayments({ week, people, onChanged }: { week: DueWeek; people: Person[]; onChanged: () => void }) {
  // Whoever was paid keeps their place: another person must not slide under a second tap on "שולם".
  const [order] = React.useState(() => week.people.map((p) => p.employee_id));
  const place = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const list = [...week.people].sort((a, b) => place(a.employee_id) - place(b.employee_id));
  const onTheWay = week.people.reduce((a, p) => a + (p.coming?.amount ?? 0), 0);
  return (
    <>
      <div className="px-1">
        <Lead label={week.isCurrent ? "נשאר לשלם השבוע" : `נשאר לשלם, שבוע ${fmtDate(week.weekStart)}`} value={shekels(week.left)} tone={week.left > 0 ? undefined : "text-success"}>
          {/* Always one line, so the rows stay in place when the week changes. */}
          <div className="min-h-5 truncate text-[13px] leading-5 text-muted-foreground">
            {week.isCurrent ? (onTheWay > 0 ? `ועוד ${shekels(onTheWay)} בדרך, מהזמנות דרך קישורים` : "השבוע עוד לא נגמר: הסכום יכול לגדול") : week.left > 0 ? `מתוך ${shekels(week.total)}` : week.total > 0 ? "הכל שולם" : ""}
          </div>
        </Lead>
      </div>
      <div className="flex flex-col gap-2">
        <Head>למי משלמים</Head>
        {week.people.length === 0 ? (
          <Muted className="px-1">אין שכר בשבוע הזה</Muted>
        ) : (
          <Box className="py-0.5">
            {list.map((p) => (
              <PersonRow key={p.employee_id} weekStart={week.weekStart} person={p} people={people} onChanged={onChanged} />
            ))}
          </Box>
        )}
      </div>
    </>
  );
}

function PersonRow({
  weekStart,
  person,
  people,
  onChanged,
}: {
  weekStart: string;
  person: DuePerson;
  people: Person[];
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [amount, setAmount] = React.useState(person.left > 0 ? String(person.left) : "");
  const [busy, setBusy] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [desc, setDesc] = React.useState("");
  const [extra, setExtra] = React.useState("");
  const [moving, setMoving] = React.useState(false);
  const [moveTo, setMoveTo] = React.useState("");
  const [moveAmount, setMoveAmount] = React.useState("");

  React.useEffect(() => setAmount(person.left > 0 ? String(person.left) : ""), [person.left]);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast({ title: done, variant: "success" });
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
      // Someone else may have changed it meanwhile (a second owner paying).
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const pay = () => {
    // An emptied box pays what is left (its placeholder).
    const n = Number(amount.trim() === "" ? person.left : amount);
    if (!Number.isFinite(n) || n <= 0) {
      toast({ title: "כתבו סכום גדול מ-0", variant: "error" });
      return;
    }
    void run(
      () => sendJson("/api/staff/payroll/payments", "POST", { employee_id: person.employee_id, week_start: weekStart, amount: n, paid_before: person.paid }),
      `נרשם: שולם ${shekels(n)} ל${person.full_name}`,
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

  // Part of the pay went to someone else (minus here, plus there), or the week closes for what was paid.
  const move = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(moveAmount);
    const to = people.find((p) => p.id === moveTo);
    if (!to || !Number.isFinite(n) || n <= 0) {
      toast({ title: "בחרו עובד וסכום גדול מ-0", variant: "error" });
      return;
    }
    void run(async () => {
      await sendJson("/api/staff/payroll/moves", "POST", { week_start: weekStart, from_employee_id: person.employee_id, to_employee_id: to.id, amount: n });
      setMoving(false);
      setMoveTo("");
      setMoveAmount("");
    }, `${shekels(n)} עברו ל${to.name}`);
  };
  const settle = () =>
    window.confirm(`לסגור את השבוע של ${person.full_name} ב-${shekels(person.paid)} ששולמו? ${shekels(person.left)} לא ישולמו.`) &&
    void run(
      () => sendJson("/api/staff/payroll/moves", "POST", { week_start: weekStart, from_employee_id: person.employee_id, to_employee_id: null, amount: person.left }),
      "השבוע נסגר בסכום ששולם",
    );
  const startMove = () => {
    setMoving(true);
    setMoveAmount(person.left > 0 ? String(person.left) : "");
  };

  const cancelPayment = (pay: { id: string; amount: number }) =>
    window.confirm(`לבטל את התשלום של ${shekels(pay.amount)}?`) &&
    void run(() => sendJson(`/api/staff/payroll/payments/${pay.id}`, "DELETE"), "התשלום בוטל");

  const [open, setOpen] = React.useState(false);
  const payout = people.find((p) => p.id === person.employee_id)?.payout ?? null;
  const how = payoutText(payout);
  const last = person.payments[person.payments.length - 1];
  const done = person.left === 0 && person.due > 0;
  const coming = person.coming;
  // Only orders that are still on their way: nothing to pay yet.
  const onlyComing = !!coming && person.due === 0 && person.paid === 0;
  // What "שולם" records: shown on the row itself, also when another amount was typed inside.
  const typed = Number(amount.trim() === "" ? person.left : amount);
  const toPay = Number.isFinite(typed) && typed > 0 ? typed : 0;
  const counted = person.parts.filter((x) => !x.excluded);
  // With more than one part the closed row names them in short, so none is cut off.
  const short = counted.map((x) => (x.key === "base" && counted.length > 1 ? "עבודה" : x.label));

  return (
    <FoldRow
      title={person.full_name}
      sub={
        done ? (
          <span className="inline-flex items-center gap-1 text-success">
            שולם
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        ) : person.paid > 0 ? (
          <span className="truncate">
            שולם {shekels(person.paid)} מתוך {shekels(person.due)}
          </span>
        ) : toPay > 0 && toPay !== person.left ? (
          <span className="truncate">מתוך {shekels(person.left)}</span>
        ) : onlyComing ? (
          <span className="truncate">{how && `${how} · `}{ordersPartLabel(coming.orders)}</span>
        ) : (
          <span className="truncate">{how && `${how} · `}{short.length > 0 ? short.join(" · ") : person.parts.length > 0 ? "לא משלמים השבוע" : "אין שכר"}</span>
        )
      }
      end={<span className={cn((done || onlyComing) && "text-muted-foreground")}>{shekels(done ? person.paid : onlyComing ? coming.amount : toPay || person.left)}</span>}
      open={open}
      onToggle={() => setOpen((o) => !o)}
      action={
        // One width for all, so the amounts stay in line.
        <span className="-me-1.5 flex w-[3.75rem] shrink-0 justify-center">
          {done
            ? last && (
                <IconButton label="ביטול התשלום" disabled={busy} onClick={() => cancelPayment(last)} className="text-muted-foreground hover:text-foreground disabled:opacity-50">
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                </IconButton>
              )
            : onlyComing && toPay === 0 ? (
                <span className="text-[13px] text-muted-foreground">בדרך</span>
              ) : toPay > 0 && (
                // In words and not an icon: it records money.
                <button type="button" disabled={busy} onClick={pay} aria-label={`שולם ${shekels(toPay)} ל${person.full_name}`} className="inline-flex min-h-11 items-center disabled:opacity-50">
                  <span className="inline-flex min-h-9 items-center rounded-full bg-line px-3.5 text-sm font-medium">שולם</span>
                </button>
              )}
        </span>
      }
    >
      <div className="text-sm">
        {!done && (
          <div className="flex min-h-11 items-center justify-between gap-2">
            <span>{how ? `לשלם ב: ${how}` : "עוד לא בחרו איך לקבל את השכר"}</span>
            {payout?.method === "bit" && payout.phone && (
              <button
                type="button"
                aria-label={`להעתיק את המספר של ${person.full_name}`}
                onClick={async () => toast((await copyText(payout.phone!)) ? { title: "המספר הועתק", variant: "success" } : { title: payout.phone!, variant: "error" })}
                className="inline-flex min-h-11 items-center gap-1.5 tabular-nums"
              >
                <bdi dir="ltr">{payout.phone}</bdi>
                <Copy className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {person.parts.map((part, i) => (
          <Detail
            key={i}
            crossed={part.excluded}
            before={
              // ✓ = paid this week, ✗ = skipped this week only.
              <button
                type="button"
                role="switch"
                aria-checked={!part.excluded}
                aria-label={`לשלם השבוע: ${part.label}`}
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
                className="-ms-2.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              >
                <span className={cn("inline-flex h-6 w-6 items-center justify-center rounded-full", part.excluded ? "bg-attention-soft text-attention-ink" : "bg-success-soft text-success")}>
                  {part.excluded ? <X className="h-3.5 w-3.5" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                </span>
              </button>
            }
            name={part.label}
            amount={shekels(part.amount)}
            action={
              part.entryId && (
                <IconButton
                  label={`מחיקת ${part.label}`}
                  className="text-muted-foreground hover:text-attention-ink"
                  disabled={busy}
                  onClick={() =>
                    window.confirm(`למחוק את "${part.label}"?`) &&
                    void run(() => sendJson(`/api/staff/payroll/entries/${part.entryId}`, "DELETE"), "השורה נמחקה")
                  }
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </IconButton>
              )
            }
          />
        ))}
        {coming && <Detail quiet name={`${ordersPartLabel(coming.orders)}, בדרך ללקוח`} amount={shekels(coming.amount)} />}
        {person.parts.length > 1 && <Detail strong name="סה״כ לשבוע" amount={shekels(person.due)} />}
        {person.payments.map((x) => (
          <Detail
            key={x.id}
            quiet
            name={`שולם · ${fmtDateTime(x.paid_at)}`}
            amount={shekels(x.amount)}
            action={
              <IconButton label={`ביטול התשלום של ${shekels(x.amount)}`} disabled={busy} onClick={() => cancelPayment(x)} className="hover:text-foreground">
                <Undo2 className="h-4 w-4" aria-hidden="true" />
              </IconButton>
            }
          />
        ))}
        {!done && (
          <label className="flex min-h-12 items-center justify-between gap-2">
            <span>כמה לשלם עכשיו</span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true">₪</span>
              <input
                type="number"
                inputMode="decimal"
                enterKeyHint="done"
                min={0}
                dir="ltr"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && pay()}
                placeholder={person.left > 0 ? String(person.left) : undefined}
                aria-label={`סכום לתשלום ל${person.full_name}`}
                className={cn(SOFT_FIELD, "w-24 px-1")}
              />
            </span>
          </label>
        )}

        {/* The rare actions (owner, 2026-12-19). */}
        <div className="flex flex-wrap gap-x-1.5">
          {person.due > 0 && (
            <ActionChip on={moving} onClick={() => (moving ? setMoving(false) : (setAdding(false), startMove()))}>
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              העברה לעובד
            </ActionChip>
          )}
          <ActionChip on={adding} onClick={() => (setMoving(false), setAdding((a) => !a))}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            תוספת
          </ActionChip>
          {person.paid > 0 && person.left > 0 && (
            <ActionChip disabled={busy} onClick={settle}>
              <CircleCheck className="h-4 w-4" aria-hidden="true" />
              לסגור ב-{shekels(person.paid)}
            </ActionChip>
          )}
        </div>
        {moving && (
          <form onSubmit={move} className="mt-1.5 flex items-center gap-1.5">
            <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="לאיזה עובד" className={cn(SOFT_FIELD, "flex-1 px-2 text-start")}>
              <option value="">למי עבר?</option>
              {people
                .filter((p) => p.id !== person.employee_id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
            <input type="number" inputMode="decimal" min={0} dir="ltr" value={moveAmount} onChange={(e) => setMoveAmount(e.target.value)} placeholder="₪" aria-label="כמה עבר" className={cn(SOFT_FIELD, "w-20 px-1")} />
            <Btn small type="submit" disabled={busy}>
              העבר
            </Btn>
          </form>
        )}
        {adding && (
          <form onSubmit={addItem} className="mt-1.5 flex items-center gap-1.5">
            <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="על מה? שעה נוספת" aria-label="על מה" className={cn(SOFT_FIELD, "flex-1 px-2.5 text-start")} />
            <input type="number" inputMode="decimal" min={0} dir="ltr" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="₪" aria-label="סכום" className={cn(SOFT_FIELD, "w-20 px-1")} />
            <Btn small type="submit" disabled={busy}>
              הוסף
            </Btn>
          </form>
        )}
      </div>
    </FoldRow>
  );
}

/** One line of an opened person. The icon has its own column, so the amounts stay in line. */
function Detail({
  before,
  name,
  amount,
  action,
  crossed,
  strong,
  quiet,
}: {
  before?: React.ReactNode;
  name: string;
  amount: string;
  action?: React.ReactNode;
  crossed?: boolean;
  strong?: boolean;
  quiet?: boolean;
}) {
  return (
    <div className={cn("flex min-h-11 items-center", (crossed || quiet) && "text-muted-foreground", strong && "font-medium")}>
      {before}
      <span className={cn("min-w-0 flex-1 break-words leading-tight", crossed && "line-through")}>{name}</span>
      <span className={cn("shrink-0 ps-2 tabular-nums", crossed && "line-through")}>{amount}</span>
      <span className="-me-2 ms-0.5 flex w-11 shrink-0 justify-center">{action}</span>
    </div>
  );
}

function ActionChip({ on = false, children, ...rest }: { on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-pressed={on} className="inline-flex min-h-11 items-center transition active:opacity-70 disabled:opacity-50" {...rest}>
      <span className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm", on ? "bg-primary text-white" : "bg-line text-foreground")}>{children}</span>
    </button>
  );
}
