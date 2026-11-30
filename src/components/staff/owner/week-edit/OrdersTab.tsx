"use client";

import * as React from "react";
import { Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { FormError, NativeSelect } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import { addDays } from "@/lib/staff/week";
import { cn, formatILS } from "@/lib/utils";
import type { WeekOrderView } from "@/lib/staff/owner/week-edit-parts";
import { EmptyState, ErrorState, LoadingState, fmtDate, sendJson, useStaffJson } from "../shared";
import { Section } from "./SummaryTab";

const CHANNEL: Record<WeekOrderView["channel"], string> = {
  preorder: "הזמנה מראש",
  live: "בלייב",
  manual: "ידני",
  stall: "דוכן",
};
const PAY: Record<string, string> = { bit: T.bit, cash: T.cash, paybox: T.paybox };
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

function payLabel(m: string | null) {
  return m ? PAY[m] ?? m : "בלי אמצעי תשלום";
}

function PaySelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <NativeSelect aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">בלי אמצעי תשלום</option>
      <option value="bit">{T.bit}</option>
      <option value="cash">{T.cash}</option>
      <option value="paybox">{T.paybox}</option>
    </NativeSelect>
  );
}

/** Orders and stall sales of a past week: amount, payment, cancel / count again, delete, add a sale. */
export function OrdersTab({ weekStart, onChanged }: { weekStart: string; onChanged: () => void }) {
  const url = `/api/staff/week/${weekStart}/orders`;
  const { data, error, loading, reload } = useStaffJson<{ orders: WeekOrderView[]; closed: boolean }>(url);
  const { toast } = useToast();
  const [editing, setEditing] = React.useState<string | null>(null);
  const [confirmDel, setConfirmDel] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast({ title: done, variant: "success" });
      setEditing(null);
      setConfirmDel(null);
      await reload();
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data) return null;
  const counted = data.orders.filter((o) => o.status !== "cancelled");
  const total = counted.reduce((s, o) => s + o.total_amount, 0);

  return (
    <div className="space-y-4">
      <AddSale
        weekStart={weekStart}
        onAdded={() => {
          void reload();
          onChanged();
        }}
      />

      <Section
        title={`הזמנות ומכירות (${counted.length} · ${formatILS(total)})`}
        hint="שינוי כאן משנה רק את הכסף של השבוע. המלאי לא זז, כי השבוע כבר נגמר."
      >
        {data.orders.length === 0 ? (
          <EmptyState title="אין הזמנות בשבוע הזה" />
        ) : (
          <ul className="divide-y">
            {data.orders.map((o) => {
              const cancelled = o.status === "cancelled";
              return (
                <li key={o.id} className="py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className={cn("min-w-0 text-sm", cancelled && "text-muted-foreground line-through")}>
                      <span className="block truncate font-medium">{o.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {fmtDate(o.created_at)} · {CHANNEL[o.channel]} · {payLabel(o.payment_method)}
                        {cancelled && " · בוטלה"}
                      </span>
                      {o.items && <span className="block truncate text-xs text-muted-foreground">{o.items}</span>}
                    </div>
                    <span className={cn("shrink-0 font-bold tabular-nums", cancelled && "text-muted-foreground line-through")}>
                      {formatILS(o.total_amount)}
                    </span>
                  </div>

                  {editing === o.id ? (
                    <OrderEditor order={o} weekStart={weekStart} busy={busy} onCancel={() => setEditing(null)} act={act} />
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Button variant="outline" size="sm" className="h-11 px-2 text-xs sm:h-8" onClick={() => setEditing(o.id)}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        ערוך
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-11 px-2 text-xs sm:h-8"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => sendJson(`${url}/${o.id}`, "PATCH", { cancelled: !cancelled }),
                            cancelled ? "ההזמנה נספרת שוב" : "ההזמנה בוטלה",
                          )
                        }
                      >
                        {cancelled ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : <X className="h-4 w-4" aria-hidden="true" />}
                        {cancelled ? "החזר" : "בטל"}
                      </Button>
                      {confirmDel === o.id ? (
                        <Button
                          variant="destructive"
                          size="sm"
                          className="h-11 px-2 text-xs sm:h-8"
                          disabled={busy}
                          onClick={() => void act(() => sendJson(`${url}/${o.id}`, "DELETE"), "ההזמנה נמחקה")}
                        >
                          בטוח? מחק לגמרי
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-11 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive sm:h-8"
                          onClick={() => setConfirmDel(o.id)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          מחק
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}

function OrderEditor({
  order,
  weekStart,
  busy,
  onCancel,
  act,
}: {
  order: WeekOrderView;
  weekStart: string;
  busy: boolean;
  onCancel: () => void;
  act: (fn: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const [amount, setAmount] = React.useState(String(order.total_amount));
  const [pay, setPay] = React.useState(order.payment_method ?? "");
  const [err, setErr] = React.useState<string | null>(null);

  function save() {
    const v = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(v) || v < 0) return setErr("כתבו סכום (0 ומעלה).");
    setErr(null);
    void act(
      () =>
        sendJson(`/api/staff/week/${weekStart}/orders/${order.id}`, "PATCH", {
          total_amount: v,
          payment_method: pay || null,
        }),
      "ההזמנה עודכנה",
    );
  }

  return (
    <div className="mt-2 space-y-2 rounded-md bg-muted/40 p-2">
      <div className="grid grid-cols-2 gap-2">
        <Input
          aria-label="סכום"
          className="h-11 md:h-10"
          type="number"
          inputMode="decimal"
          min={0}
          dir="ltr"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <PaySelect label="אמצעי תשלום" value={pay} onChange={setPay} />
      </div>
      <FormError message={err} />
      <div className="flex gap-2">
        <Button size="sm" className="h-11 sm:h-9" disabled={busy} onClick={save}>
          {busy ? T.saving : T.save}
        </Button>
        <Button size="sm" variant="outline" className="h-11 sm:h-9" onClick={onCancel}>
          {T.cancel}
        </Button>
      </div>
    </div>
  );
}

/** A sale that was never written down: income only (no bouquets, no stock). */
function AddSale({ weekStart, onAdded }: { weekStart: string; onAdded: () => void }) {
  const { toast } = useToast();
  const [kind, setKind] = React.useState<"stall" | "website">("stall");
  const [day, setDay] = React.useState(addDays(weekStart, 5));
  const [amount, setAmount] = React.useState("");
  const [pay, setPay] = React.useState("cash");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function add() {
    const v = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(v) || v <= 0) return setErr("כתבו סכום גדול מ-0.");
    setErr(null);
    setBusy(true);
    try {
      await sendJson(`/api/staff/week/${weekStart}/orders`, "POST", {
        kind,
        date: day,
        amount: v,
        payment_method: pay || null,
        note: note.trim() || undefined,
      });
      toast({ title: "המכירה נוספה", variant: "success" });
      setAmount("");
      setNote("");
      onAdded();
    } catch (e) {
      setErr(e instanceof Error ? e.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="הוספת מכירה" hint="מכירה שלא נרשמה בזמן. נכנסת להכנסות של השבוע בלבד, בלי זרים ובלי מלאי.">
      <div className="grid grid-cols-2 gap-2">
        <NativeSelect aria-label="סוג" value={kind} onChange={(e) => setKind(e.target.value as "stall" | "website")}>
          <option value="stall">מכירה בדוכן</option>
          <option value="website">הזמנה (אתר / טלפון)</option>
        </NativeSelect>
        <NativeSelect aria-label="יום" value={day} onChange={(e) => setDay(e.target.value)}>
          {DAYS.map((d, i) => {
            const date = addDays(weekStart, i);
            return (
              <option key={date} value={date}>
                {d} {fmtDate(date)}
              </option>
            );
          })}
        </NativeSelect>
        <Input
          aria-label="סכום"
          className="h-11 md:h-10"
          type="number"
          inputMode="decimal"
          min={0}
          dir="ltr"
          placeholder="סכום"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <PaySelect label="אמצעי תשלום" value={pay} onChange={setPay} />
      </div>
      <Input aria-label="הערה" className="h-11 md:h-10" maxLength={200} placeholder="הערה (לא חובה)" value={note} onChange={(e) => setNote(e.target.value)} />
      <FormError message={err} />
      <Button variant="outline" className="h-11 w-full sm:h-10" disabled={busy} onClick={() => void add()}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        הוספת מכירה
      </Button>
    </Section>
  );
}
