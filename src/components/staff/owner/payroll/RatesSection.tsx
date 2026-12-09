"use client";

import * as React from "react";
import { useToast } from "@/components/ui/toaster";
import { fmtDate, sendJson, useStaffJson } from "@/components/staff/owner/shared";
import { defaultPayFor, followersToUpdate, parsePayDefaults, payValuesOf, samePay, type PayDefaults, type PayValues } from "@/lib/staff/pay-defaults";
import { Btn, Fold, Muted } from "@/components/staff/ui/kit";
import { ROLE_LABELS, WORK_TYPE_LABELS, type StaffRole, type WorkType } from "@/lib/staff/access";
import { T } from "@/lib/staff/labels";
import { formatILS } from "@/lib/utils";
import type { PayrollEmployeeView, PayrollResponse } from "@/lib/staff/owner/pay-summary";
import { P } from "./labels";

/**
 * "קביעת שכר" (owner, 2026-12-09): pay is set once per job, and every
 * employee gets their job's pay automatically. Below, the employees: "לפי
 * התפקיד", or their own pay; tap one to give them their own.
 */
export function RatesSection({ data, onChanged }: { data: PayrollResponse; onChanged: () => void }) {
  const [editing, setEditing] = React.useState<PayrollEmployeeView | null>(null);
  const defaults = useStaffJson<{ defaults: PayDefaults }>("/api/staff/payroll/defaults");
  const { toast } = useToast();
  const d = defaults.data?.defaults ?? null;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="rounded-xl border border-border bg-card px-3.5 py-1">
        <div className="flex min-h-11 items-center">
          <b className="font-medium">שכר לפי תפקיד</b>
        </div>
        {d ? (
          <JobPay key={JSON.stringify(d)} data={data} saved={d} onSaved={() => { void defaults.reload(); onChanged(); }} />
        ) : (
          <Muted className="py-2">{defaults.error ?? "טוען…"}</Muted>
        )}
        <div className="border-t border-[#ECE8DE]">
          <BudgetLine data={data} onChanged={onChanged} />
        </div>
      </div>

      <Fold
        title="עובדים"
        summary={d ? `${data.employees.filter((e) => !samePay(payValuesOf(e.current), defaultPayFor(e, d))).length} עם שכר אישי` : undefined}
      >
        {data.employees.length === 0 && <Muted className="py-2">{P.noEmployees}</Muted>}
        {data.employees.map((e) => {
          const own = d ? !samePay(payValuesOf(e.current), defaultPayFor(e, d)) : false;
          const isOpen = editing?.id === e.id;
          return (
            <div key={e.id} className="border-t border-[#ECE8DE] first:border-t-0">
              <button
                type="button"
                onClick={() => setEditing(isOpen ? null : e)}
                aria-expanded={isOpen}
                className="flex min-h-12 w-full items-center justify-between gap-2 text-start"
              >
                <span className="min-w-0 truncate">
                  {e.full_name} <span className="text-sm text-muted-foreground">· {rolesOf(e)}</span>
                </span>
                <span className={own ? "shrink-0 text-sm font-medium" : "shrink-0 text-sm text-muted-foreground"}>
                  {!d ? "" : own ? payText(e) : "לפי התפקיד"}
                </span>
              </button>
              {isOpen && (
                <PersonPay
                  employee={e}
                  jobPay={d ? defaultPayFor(e, d) : null}
                  own={own}
                  onSaved={() => {
                    setEditing(null);
                    toast({ title: T.saved, variant: "success" });
                    onChanged();
                  }}
                />
              )}
            </div>
          );
        })}
      </Fold>
    </div>
  );
}

/** The pay of each job, edited in place; saving moves everyone who follows it. */
function JobPay({ data, saved, onSaved }: { data: PayrollResponse; saved: PayDefaults; onSaved: () => void }) {
  const { toast } = useToast();
  const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [driverType, setDriverType] = React.useState<"per_shift" | "hourly">(saved.driver?.pay_type ?? "per_shift");
  const [v, setV] = React.useState({
    driver: str(saved.driver?.pay_rate),
    ops_manager: str(saved.ops_manager),
    customer_manager: str(saved.customer_manager),
    marketing: str(saved.marketing),
    order_pay: str(saved.order_pay),
  });
  const [busy, setBusy] = React.useState(false);
  const num = (x: string) => (x.trim() === "" ? null : Number(x));
  const next: PayDefaults = {
    driver: num(v.driver) !== null ? { pay_type: driverType, pay_rate: num(v.driver)! } : null,
    ops_manager: num(v.ops_manager),
    customer_manager: num(v.customer_manager),
    marketing: num(v.marketing),
    order_pay: num(v.order_pay),
  };
  const dirty = JSON.stringify(next) !== JSON.stringify(parsePayDefaults(saved));
  const moves = followersToUpdate(
    data.employees.map((e) => ({ ...e, pay: payValuesOf(e.current) })),
    saved,
    next,
  ).length;
  const hasMarketing = data.employees.some((e) => e.roles.includes("marketing"));

  async function save() {
    if (Object.values(v).some((x) => x.trim() !== "" && !(Number(x) >= 0))) return toast({ title: "כתבו סכומים 0 ומעלה", variant: "error" });
    setBusy(true);
    try {
      const r = await sendJson<{ updated: number }>("/api/staff/payroll/defaults", "PUT", next);
      toast({ title: r.updated > 0 ? `נשמר · עודכן ל-${r.updated} עובדים` : "נשמר", variant: "success" });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof typeof v, label: string) => (
    <span className="flex items-center gap-1">
      ₪
      <input
        type="number"
        inputMode="decimal"
        min={0}
        dir="ltr"
        value={v[key]}
        onChange={(e) => setV((o) => ({ ...o, [key]: e.target.value }))}
        aria-label={label}
        className="h-10 w-20 rounded-lg border border-border bg-white text-center tabular-nums"
      />
    </span>
  );
  const row = (label: string, unit: React.ReactNode, input: React.ReactNode) => (
    <div className="flex min-h-12 items-center justify-between gap-2 border-t border-[#ECE8DE]">
      <span>
        {label} <span className="text-sm text-muted-foreground">{unit}</span>
      </span>
      {input}
    </div>
  );

  return (
    <div>
      {row(
        "נהג",
        <select
          value={driverType}
          onChange={(e) => setDriverType(e.target.value as "per_shift" | "hourly")}
          aria-label="נהג: למשמרת או לשעה"
          className="rounded-md bg-transparent text-sm text-muted-foreground underline underline-offset-2"
        >
          <option value="per_shift">למשמרת</option>
          <option value="hourly">לשעה</option>
        </select>,
        field("driver", "שכר נהג"),
      )}
      {row("מנהל תפעול", "לשבוע", field("ops_manager", "מנהל תפעול לשבוע"))}
      {row("אחראי הזמנות", "לשבוע", field("customer_manager", "אחראי הזמנות לשבוע"))}
      {row("אחראי הזמנות", "לכל הזמנה דרך הקישור שלו", field("order_pay", "אחראי הזמנות לכל הזמנה"))}
      {hasMarketing && row("שיווק", "לשבוע", field("marketing", "שיווק לשבוע"))}
      {dirty && (
        <Btn className="my-2" disabled={busy} onClick={() => void save()}>
          {busy ? "שומר…" : moves > 0 ? `שמור · יעודכן ל-${moves} עובדים מהשבוע` : "שמור"}
        </Btn>
      )}
    </div>
  );
}

/** The employee's pay in a few words: "₪350 למשמרת · ₪100 לשבוע · ₪5 להזמנה", or "מהתקציב". */
function payText(e: PayrollEmployeeView): string {
  const parts: string[] = [];
  const c = e.current;
  if (c.pay_type && c.pay_rate !== null) parts.push(`${formatILS(c.pay_rate)} ${c.pay_type === "hourly" ? "לשעה" : "למשמרת"}`);
  if (e.paysResponsibility && c.responsibility_pay) parts.push(`${formatILS(c.responsibility_pay)} לשבוע`);
  if (e.paysOrders && c.order_pay) parts.push(`${formatILS(c.order_pay)} להזמנה`);
  if (parts.length === 0) return e.budgetPaid ? "מהתקציב" : "לא נקבע";
  return parts.join(" · ");
}

function rolesOf(e: PayrollEmployeeView): string {
  const list = e.roles.filter((r) => r !== "worker" && r in ROLE_LABELS) as StaffRole[];
  if (list.length) return list.map((r) => ROLE_LABELS[r]).join(" · ");
  const work = e.work_types.map((w) => WORK_TYPE_LABELS[w as WorkType]).filter(Boolean);
  return work.length ? work.join(" · ") : ROLE_LABELS.worker;
}

/**
 * Personal pay, opened under the employee's line: only the fields their job
 * has, "שמור", and "חזרה לשכר לפי התפקיד".
 */
function PersonPay({
  employee,
  jobPay,
  own,
  onSaved,
}: {
  employee: PayrollEmployeeView;
  jobPay: PayValues | null;
  own: boolean;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const c = employee.current;
  const driver = employee.work_types.includes("supply_runner");
  const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [payType, setPayType] = React.useState<"hourly" | "per_shift">(c.pay_type === "hourly" ? "hourly" : "per_shift");
  const [rate, setRate] = React.useState(str(c.pay_rate));
  const [resp, setResp] = React.useState(str(c.responsibility_pay));
  const [orderPay, setOrderPay] = React.useState(str(c.order_pay));
  const [busy, setBusy] = React.useState(false);
  const num = (x: string) => (x.trim() === "" ? null : Number(x));

  async function save(values: PayValues) {
    setBusy(true);
    try {
      await sendJson("/api/staff/payroll/rates", "PUT", {
        employee_id: employee.id,
        pay_type: values.pay_rate !== null ? (values.pay_type ?? "per_shift") : null,
        pay_rate: values.pay_rate,
        responsibility_pay: employee.paysResponsibility ? values.responsibility_pay : null,
        ...(employee.paysOrders ? { order_pay: values.order_pay } : {}),
      });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const input = (value: string, set: (v: string) => void, label: string) => (
    <span className="flex items-center gap-1">
      ₪
      <input
        type="number"
        inputMode="decimal"
        min={0}
        dir="ltr"
        value={value}
        onChange={(e) => set(e.target.value)}
        aria-label={label}
        className="h-10 w-20 rounded-lg border border-border bg-white text-center tabular-nums"
      />
    </span>
  );
  const line = (label: React.ReactNode, field: React.ReactNode) => (
    <div className="flex min-h-11 items-center justify-between gap-2 text-sm">
      <span>{label}</span>
      {field}
    </div>
  );
  const nothing = !driver && !employee.paysResponsibility && !employee.paysOrders;

  return (
    <div className="pb-2">
      {nothing && <Muted className="pb-1">{employee.budgetPaid ? "משולם מהתקציב השבועי" : "אין לו שכר לקבוע כאן"}</Muted>}
      {driver &&
        line(
          <select
            value={payType}
            onChange={(e) => setPayType(e.target.value as "hourly" | "per_shift")}
            aria-label="למשמרת או לשעה"
            className="bg-transparent underline underline-offset-2"
          >
            <option value="per_shift">איסוף מהספק, למשמרת</option>
            <option value="hourly">איסוף מהספק, לשעה</option>
          </select>,
          input(rate, setRate, "תעריף איסוף"),
        )}
      {employee.paysResponsibility && line("לשבוע על האחריות", input(resp, setResp, "לשבוע על האחריות"))}
      {employee.paysOrders && line("לכל הזמנה דרך הקישור", input(orderPay, setOrderPay, "לכל הזמנה"))}
      {!nothing && (
        <div className="mt-1 flex items-center gap-3">
          <Btn
            small
            disabled={busy}
            onClick={() =>
              void save({ pay_type: payType, pay_rate: driver ? num(rate) : null, responsibility_pay: num(resp), order_pay: num(orderPay) })
            }
          >
            שמור
          </Btn>
          {own && jobPay && (
            <button type="button" disabled={busy} onClick={() => void save(jobPay)} className="min-h-11 text-sm underline underline-offset-2">
              חזרה לשכר לפי התפקיד
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The week's budget for sellers and the courier, changed in place. */
function BudgetLine({ data, onChanged }: { data: PayrollResponse; onChanged: () => void }) {
  const [amount, setAmount] = React.useState(data.budget.amount != null ? String(data.budget.amount) : "");
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();
  React.useEffect(() => {
    setAmount(data.budget.amount != null ? String(data.budget.amount) : "");
  }, [data.budget.amount]);
  const dirty = amount !== (data.budget.amount != null ? String(data.budget.amount) : "");

  async function save() {
    const n = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(n) || n < 0) return toast({ title: "כתבו סכום 0 ומעלה", variant: "error" });
    setBusy(true);
    try {
      await sendJson("/api/staff/schedule/pay", "PUT", { week: data.week.weekStart, amount: n });
      toast({ title: T.saved, variant: "success" });
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-12 items-center justify-between gap-2">
      <span className="min-w-0">
        תקציב מוכרים ושליח
        <span className="block text-xs text-muted-foreground">חולק {formatILS(data.budget.allocated)} · לשבוע של {fmtDate(data.week.weekStart)}</span>
      </span>
      {data.budget.closed ? (
        <b className="font-medium">{data.budget.amount != null ? formatILS(data.budget.amount) : "—"}</b>
      ) : (
        <span className="flex shrink-0 items-center gap-1">
          ₪
          <input
            type="number"
            inputMode="decimal"
            min={0}
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void save()}
            aria-label="תקציב לשבוע"
            className="h-10 w-20 rounded-lg border border-border bg-white text-center tabular-nums"
          />
          {dirty && (
            <Btn small disabled={busy} onClick={() => void save()}>
              שמור
            </Btn>
          )}
        </span>
      )}
    </div>
  );
}
