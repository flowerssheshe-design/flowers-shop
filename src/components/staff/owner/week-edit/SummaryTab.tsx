"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { Field, FormError, NativeSelect } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import { cn, formatILS } from "@/lib/utils";
import type { MoneyWeek } from "@/lib/staff/owner/money";
import type { WeekEditData } from "@/lib/staff/owner/week-edit";
import { LoadingState, ErrorState, sendJson, useStaffJson } from "../shared";

const NO_ACCOUNT = "__name__";

export function toNum(s: string): number | null {
  if (s.trim() === "" || s.trim() === "-") return 0;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <h3 className="font-semibold">{title}</h3>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </section>
  );
}

/**
 * The first tab of the week edit page: each person's saved pay, the week's
 * one-off payments (also to someone without an account), and manual
 * corrections to income / supplier / expenses.
 */
/** What the page's save button got: nothing to save, saved, or an error shown in the form. */
export type SaveResult = "none" | "saved" | "error";

export function WeekSummaryTab({
  week,
  onChanged,
  saveRef,
}: {
  week: MoneyWeek;
  onChanged: () => void;
  /** The page's one "שמירה" button calls this. */
  saveRef: React.MutableRefObject<(() => Promise<SaveResult>) | null>;
}) {
  const { data, error, loading, reload } = useStaffJson<WeekEditData>(`/api/staff/week/${week.weekStart}`);
  const { toast } = useToast();
  const [pay, setPay] = React.useState<Record<string, string>>({});
  const [adj, setAdj] = React.useState({ revenue: "", supplier: "", expenses: "", note: "" });
  const [left, setLeft] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const loaded = React.useRef(false);

  // Fill the form once, from the first load.
  React.useEffect(() => {
    if (!data || loaded.current) return;
    loaded.current = true;
    setPay(Object.fromEntries(data.pay.map((p) => [p.employee_id, String(p.amount)])));
    setLeft(String(data.budget.left));
    const a = data.adjust;
    setAdj({
      revenue: a.revenue ? String(a.revenue) : "",
      supplier: a.supplier ? String(a.supplier) : "",
      expenses: a.expenses ? String(a.expenses) : "",
      note: a.note ?? "",
    });
  }, [data]);

  // Live preview of the week's net after the changes.
  const f = week.finance;
  const old = week.adjust ?? { revenue: 0, supplier: 0, expenses: 0 };
  const newAdj = { revenue: toNum(adj.revenue) ?? 0, supplier: toNum(adj.supplier) ?? 0, expenses: toNum(adj.expenses) ?? 0 };
  const payDelta = data
    ? data.pay.reduce((s, p) => s + ((toNum(pay[p.employee_id] ?? "") ?? p.amount) - p.amount), 0) +
      ((toNum(left) ?? data.budget.left) - data.budget.left)
    : 0;
  const net =
    f.netProfit +
    (newAdj.revenue - old.revenue) -
    (newAdj.supplier - old.supplier) -
    (newAdj.expenses - old.expenses) -
    payDelta;

  async function save(): Promise<SaveResult> {
    if (!data) return "none";
    setErr(null);
    const payRows: { employee_id: string; amount: number }[] = [];
    for (const p of data.pay) {
      const v = toNum(pay[p.employee_id] ?? "");
      if (v === null || v < 0) {
        setErr(`השכר של ${p.full_name} צריך להיות מספר (0 ומעלה).`);
        return "error";
      }
      if (v !== p.amount) payRows.push({ employee_id: p.employee_id, amount: v });
    }
    const leftNum = toNum(left);
    if (leftNum === null || leftNum < 0) {
      setErr("תקציב שעוד לא חולק: מספר, 0 ומעלה.");
      return "error";
    }
    const leftChanged = leftNum !== data.budget.left;
    const a = { revenue: toNum(adj.revenue), supplier: toNum(adj.supplier), expenses: toNum(adj.expenses) };
    if (a.revenue === null || a.supplier === null || a.expenses === null) {
      setErr("התיקונים צריכים להיות מספרים (אפשר עם מינוס).");
      return "error";
    }
    const cur = data.adjust;
    const adjChanged =
      a.revenue !== cur.revenue || a.supplier !== cur.supplier || a.expenses !== cur.expenses || (adj.note.trim() || null) !== cur.note;

    if (payRows.length === 0 && !adjChanged && !leftChanged) return "none";
    setBusy(true);
    try {
      await sendJson(`/api/staff/week/${week.weekStart}`, "PUT", {
        ...(payRows.length ? { pay: payRows } : {}),
        ...(leftChanged ? { budget_left: leftNum } : {}),
        ...(adjChanged ? { adjust: { revenue: a.revenue, supplier: a.supplier, expenses: a.expenses, note: adj.note.trim() || null } } : {}),
      });
      loaded.current = false;
      void reload();
      onChanged();
      return "saved";
    } catch (e) {
      setErr(e instanceof Error ? e.message : T.saveError);
      return "error";
    } finally {
      setBusy(false);
    }
  }
  // The latest save, for the page's button.
  saveRef.current = save;
  React.useEffect(() => () => {
    saveRef.current = null;
  }, [saveRef]);

  return (
    <div>
      {loading && !data ? (
        <LoadingState />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={() => void reload()} />
      ) : data ? (
        <form
          id="week-edit-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            void save().then((r) => r === "saved" && toast({ title: "נשמר", variant: "success" }));
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/50 p-3 text-sm">
            <span>הכנסות {formatILS(f.revenue.total)}</span>
            <span>ספק {formatILS(f.supplierCost)}</span>
            <span>הוצאות {formatILS(f.expenses.total)}</span>
            <span>שכר {formatILS(f.payroll)}</span>
            <span className="col-span-2 font-bold">
              רווח נקי אחרי השינויים:{" "}
              <span className={cn("tabular-nums", net < 0 ? "text-attention-ink" : "text-success")}>{formatILS(Math.round(net * 100) / 100)}</span>
            </span>
          </div>

          <Section
            title="שכר לעובדים"
            hint={
              data.closed
                ? "השכר שנשמר כשהשבוע נסגר. אפשר לשנות כל סכום (בלי התשלומים הנוספים, שמופיעים למטה)."
                : "השבוע פתוח, אז השכר מחושב עכשיו מהסידור. אם משנים סכום, השמירה סוגרת את השבוע ושומרת את הסכומים שלכם."
            }
          >
            {data.pay.length === 0 && data.budget.left === 0 && data.budget.amount === null ? (
              <p className="text-sm text-muted-foreground">אין שכר לאף עובד בשבוע הזה. אפשר להוסיף תשלום למטה.</p>
            ) : (
              <ul className="space-y-2">
                {data.pay.map((p) => (
                  <li key={p.employee_id} className="flex items-center justify-between gap-3">
                    <label htmlFor={`pay-${p.employee_id}`} className="min-w-0 text-sm">
                      <span className="block truncate font-medium">{p.full_name}</span>
                      <span className="text-xs text-muted-foreground">
                        {p.shifts} משמרות · {p.hours} שעות
                      </span>
                    </label>
                    <Input
                      id={`pay-${p.employee_id}`}
                      className="h-11 w-28 shrink-0 md:h-10"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="1"
                      dir="ltr"
                      value={pay[p.employee_id] ?? ""}
                      onChange={(e) => setPay((s) => ({ ...s, [p.employee_id]: e.target.value }))}
                    />
                  </li>
                ))}
                {(data.budget.amount !== null || data.budget.left > 0) && (
                  <li className="flex items-center justify-between gap-3 border-t pt-2">
                    <label htmlFor="pay-budget-left" className="min-w-0 text-sm">
                      <span className="block font-medium">תקציב שעוד לא חולק</span>
                      <span className="text-xs text-muted-foreground">
                        {data.budget.amount === null ? "אין תקציב" : `תקציב ${data.budget.amount} · חולק ${data.budget.allocated}`}
                      </span>
                    </label>
                    <Input
                      id="pay-budget-left"
                      className="h-11 w-28 shrink-0 md:h-10"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="1"
                      dir="ltr"
                      value={left}
                      onChange={(e) => setLeft(e.target.value)}
                    />
                  </li>
                )}
              </ul>
            )}
          </Section>

          <EntriesPart
            data={data}
            onChanged={() => {
              void reload();
              onChanged();
            }}
          />

          <Section title="תיקונים ידניים" hint="סכום שמתווסף לחישוב של השבוע. כותבים מינוס כדי להוריד (למשל -50).">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["revenue", "הכנסות"],
                  ["supplier", "ספק"],
                  ["expenses", "הוצאות"],
                ] as const
              ).map(([key, label]) => (
                <Field key={key} label={label} htmlFor={`adj-${key}`}>
                  <Input
                    id={`adj-${key}`}
                    className="h-11 md:h-10"
                    type="number"
                    inputMode="decimal"
                    step="1"
                    dir="ltr"
                    placeholder="0"
                    value={adj[key]}
                    onChange={(e) => setAdj((s) => ({ ...s, [key]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
            <Field label="הערה" htmlFor="adj-note">
              <Input
                id="adj-note"
                className="h-11 md:h-10"
                maxLength={300}
                placeholder="למשל: הזמנה ששולמה במזומן ולא נרשמה"
                value={adj.note}
                onChange={(e) => setAdj((s) => ({ ...s, note: e.target.value }))}
              />
            </Field>
            {!data.adjustReady && <p className="text-xs text-warning-ink">כדי לשמור תיקונים צריך להריץ את מיגרציה 052.</p>}
          </Section>

          <FormError message={err} />

        </form>
      ) : null}
    </div>
  );
}

/** The week's one-off payments: list, delete, add (to an employee or to a name without an account). */
function EntriesPart({ data, onChanged }: { data: WeekEditData; onChanged: () => void }) {
  const { toast } = useToast();
  const [who, setWho] = React.useState("");
  const [name, setName] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [confirmId, setConfirmId] = React.useState<string | null>(null);

  async function add() {
    setErr(null);
    if (!who) return setErr("בחרו למי התשלום.");
    const byName = who === NO_ACCOUNT;
    if (byName && name.trim().length < 2) return setErr("כתבו שם.");
    const v = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(v) || v <= 0) return setErr("כתבו סכום גדול מ-0.");
    if (description.trim().length < 2) return setErr("כתבו על מה התשלום.");
    setBusy(true);
    try {
      await sendJson("/api/staff/payroll/entries", "POST", {
        employee_id: byName ? null : who,
        payee_name: byName ? name.trim() : null,
        week_start: data.weekStart,
        amount: v,
        description: description.trim(),
      });
      toast({ title: "התשלום נוסף", variant: "success" });
      setWho("");
      setName("");
      setAmount("");
      setDescription("");
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await sendJson(`/api/staff/payroll/entries/${id}`, "DELETE");
      toast({ title: "התשלום נמחק", variant: "success" });
      setConfirmId(null);
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="תשלומים נוספים בשבוע הזה" hint="בונוס, תוספת, או תשלום למישהו בלי חשבון. נשמר מיד.">
      {data.entries.length > 0 && (
        <ul className="space-y-2">
          {data.entries.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 p-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">
                  {x.name}
                  {x.noAccount && <span className="ms-1 text-xs font-normal text-muted-foreground">(בלי חשבון)</span>}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{x.description}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="font-bold tabular-nums">{formatILS(x.amount)}</span>
                {confirmId === x.id ? (
                  <Button type="button" variant="destructive" size="sm" className="h-11 sm:h-8" disabled={busy} onClick={() => void remove(x.id)}>
                    בטוח? מחק
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 text-destructive hover:bg-destructive/10 hover:text-destructive sm:h-8"
                    onClick={() => setConfirmId(x.id)}
                    aria-label={`מחק תשלום: ${x.name} ${x.description}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2 border-t pt-2">
        <div className="grid grid-cols-2 gap-2">
          <NativeSelect aria-label="למי התשלום" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">למי?</option>
            {data.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.full_name}
              </option>
            ))}
            <option value={NO_ACCOUNT}>מישהו בלי חשבון (רק שם)</option>
          </NativeSelect>
          <Input
            aria-label="סכום"
            className="h-11 md:h-10"
            type="number"
            inputMode="decimal"
            min={0}
            step="1"
            dir="ltr"
            placeholder="סכום"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        {who === NO_ACCOUNT && (
          <Input aria-label="שם" className="h-11 md:h-10" maxLength={80} placeholder="שם" value={name} onChange={(e) => setName(e.target.value)} />
        )}
        <Input
          aria-label="על מה"
          className="h-11 md:h-10"
          maxLength={200}
          placeholder="על מה? (למשל: עזרה בדוכן)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <FormError message={err} />
        <Button type="button" variant="outline" className="h-11 w-full sm:h-10" disabled={busy} onClick={() => void add()}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          הוספת תשלום
        </Button>
      </div>
    </Section>
  );
}
