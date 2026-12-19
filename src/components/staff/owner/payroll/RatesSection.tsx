"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { fmtDate, sendJson, useStaffJson } from "@/components/staff/owner/shared";
import { defaultPayFor, parsePayDefaults, payValuesOf, samePart, withPart, type PayDefaults, type PayPart, type PayValues } from "@/lib/staff/pay-defaults";
import { Muted } from "@/components/staff/ui/kit";
import { T } from "@/lib/staff/labels";
import { cn, formatILS } from "@/lib/utils";
import type { PayrollEmployeeView, PayrollResponse } from "@/lib/staff/owner/pay-summary";

/**
 * "קביעת שכר" (owner, 2026-12-09/19): pay is set once per job. Each job opens
 * to the people who do it: everyone follows the job's pay ("לפי התפקיד")
 * unless given their own.
 */
export function RatesSection({ data, onChanged }: { data: PayrollResponse; onChanged: () => void }) {
  const defaults = useStaffJson<{ defaults: PayDefaults }>("/api/staff/payroll/defaults");
  const d = defaults.data?.defaults ?? null;

  return (
    <div className="rounded-xl border border-border bg-card px-3.5 py-1">
      <div className="flex min-h-11 items-center">
        <b className="font-medium">שכר לפי תפקיד</b>
      </div>
      {d ? (
        <JobPay
          key={JSON.stringify(d)}
          data={data}
          saved={d}
          onSaved={() => {
            void defaults.reload();
            onChanged();
          }}
          onPersonSaved={onChanged}
        />
      ) : (
        <Muted className="py-2">{defaults.error ?? "טוען…"}</Muted>
      )}
      <div className="border-t border-[#ECE8DE]">
        <BudgetLine data={data} onChanged={onChanged} />
      </div>
    </div>
  );
}

type RateType = "per_shift" | "hourly";

/** Each job: its pay (edited in place, saved together) and, opened, the people who do it. */
function JobPay({
  data,
  saved,
  onSaved,
  onPersonSaved,
}: {
  data: PayrollResponse;
  saved: PayDefaults;
  onSaved: () => void;
  onPersonSaved: () => void;
}) {
  const { toast } = useToast();
  const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [driverType, setDriverType] = React.useState<RateType>(saved.driver?.pay_type ?? "per_shift");
  const [folderType, setFolderType] = React.useState<RateType>(saved.folder?.pay_type ?? saved.driver?.pay_type ?? "per_shift");
  const [v, setV] = React.useState({
    driver: str(saved.driver?.pay_rate),
    folder: str(saved.folder?.pay_rate),
    ops_manager: str(saved.ops_manager),
    customer_manager: str(saved.customer_manager),
    marketing: str(saved.marketing),
    order_pay: str(saved.order_pay),
  });
  const [open, setOpen] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const num = (x: string) => (x.trim() === "" ? null : Number(x));
  const build = (dt: RateType, ft: RateType): PayDefaults => ({
    driver: num(v.driver) !== null ? { pay_type: dt, pay_rate: num(v.driver)! } : null,
    folder: num(v.folder) !== null ? { pay_type: ft, pay_rate: num(v.folder)! } : null,
    ops_manager: num(v.ops_manager),
    customer_manager: num(v.customer_manager),
    marketing: num(v.marketing),
    order_pay: num(v.order_pay),
  });
  const next = build(driverType, folderType);
  const people = data.employees;
  const hasMarketing = people.some((e) => e.roles.includes("marketing"));

  /** Saves on leaving a field (or changing למשמרת/לשעה) — no save button. */
  async function save(target: PayDefaults = next) {
    if (busy || JSON.stringify(target) === JSON.stringify(parsePayDefaults(saved))) return;
    if (Object.values(v).some((x) => x.trim() !== "" && !(Number(x) >= 0))) return toast({ title: "כתבו סכומים 0 ומעלה", variant: "error" });
    setBusy(true);
    try {
      const r = await sendJson<{ updated: number }>("/api/staff/payroll/defaults", "PUT", target);
      toast({ title: r.updated > 0 ? `נשמר · עודכן ל-${r.updated} עובדים` : "נשמר", variant: "success" });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof typeof v, label: string, placeholder?: string) => (
    <span className="flex shrink-0 items-center gap-1">
      ₪
      <input
        type="number"
        inputMode="decimal"
        min={0}
        dir="ltr"
        value={v[key]}
        placeholder={placeholder}
        onChange={(e) => setV((o) => ({ ...o, [key]: e.target.value }))}
        onBlur={() => void save()}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        disabled={busy}
        aria-label={label}
        className="h-10 w-20 rounded-lg border border-border bg-white text-center tabular-nums"
      />
    </span>
  );
  const typeSelect = (value: RateType, set: (t: RateType) => void, label: string, isFolder: boolean) => (
    <select
      value={value}
      onChange={(e) => {
        const t = e.target.value as RateType;
        set(t);
        void save(isFolder ? build(driverType, t) : build(t, folderType));
      }}
      aria-label={label}
      className="h-8 cursor-pointer rounded-md border-0 bg-transparent px-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <option value="per_shift">למשמרת</option>
      <option value="hourly">לשעה</option>
    </select>
  );
  const job = (key: string, label: string, unit: React.ReactNode, input: React.ReactNode, part: PayPart, members: PayrollEmployeeView[]) => {
    const isOpen = open === key;
    return (
      <div key={key} className="border-t border-[#ECE8DE]">
        <div className="flex min-h-12 items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setOpen(isOpen ? null : key)}
            aria-expanded={isOpen}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-start"
          >
            <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
            <span className="truncate">{label}</span>
            <span className="shrink-0 rounded-full bg-[#F1EEE6] px-2 py-0.5 text-xs leading-none text-muted-foreground">
              {members.length === 0 ? "אין עובדים" : members.length}
            </span>
          </button>
          <span className="flex shrink-0 items-center gap-2">
            {unit}
            {input}
          </span>
        </div>
        {isOpen && (
          <div className="-mx-3.5 border-t border-[#ECE8DE] bg-[#F9F8F4] px-3.5 py-1">
            {members.length === 0 && <Muted className="py-2">אין עובדים בתפקיד הזה</Muted>}
            {members.map((e) => (
              <PersonRate key={`${e.id}:${partValue(payValuesOf(e.current), part)}:${partValue(defaultPayFor(e, saved), part)}`} employee={e} part={part} jobPay={defaultPayFor(e, saved)} shownPay={defaultPayFor(e, next)} onSaved={onPersonSaved} />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {job(
        "driver",
        "איסוף מהספק",
        typeSelect(driverType, setDriverType, "איסוף מהספק: למשמרת או לשעה", false),
        field("driver", "שכר איסוף מהספק"),
        "pickup",
        people.filter((e) => e.work_types.includes("supply_runner")),
      )}
      {job(
        "folder",
        "מקפל דוכנים",
        typeSelect(folderType, setFolderType, "מקפל דוכנים: למשמרת או לשעה", true),
        field("folder", "שכר מקפל דוכנים", v.driver || undefined),
        "fold",
        people.filter((e) => e.work_types.includes("folder")),
      )}
      {job(
        "ops",
        "מנהל תפעול",
        <span className="text-sm text-muted-foreground">לשבוע</span>,
        field("ops_manager", "מנהל תפעול לשבוע"),
        "responsibility",
        people.filter((e) => e.roles.includes("ops_manager")),
      )}
      {job(
        "cm",
        "אחראי הזמנות",
        <span className="text-sm text-muted-foreground">לשבוע</span>,
        field("customer_manager", "אחראי הזמנות לשבוע"),
        "responsibility",
        people.filter((e) => e.roles.includes("customer_manager")),
      )}
      {job(
        "orders",
        "תוספת לכל הזמנה",
        <span className="text-sm text-muted-foreground">לכל הזמנה</span>,
        field("order_pay", "אחראי הזמנות לכל הזמנה"),
        "order",
        people.filter((e) => e.paysOrders),
      )}
      {hasMarketing &&
        job(
          "marketing",
          "שיווק",
          <span className="text-sm text-muted-foreground">לשבוע</span>,
          field("marketing", "שיווק לשבוע"),
          "responsibility",
          people.filter((e) => e.roles.includes("marketing")),
        )}
    </div>
  );
}

/** The number one part holds, or null. */
function partValue(p: PayValues, part: PayPart): number | null {
  if (part === "pickup") return p.pay_rate;
  if (part === "fold") return p.fold_pay_rate ?? null;
  if (part === "responsibility") return p.responsibility_pay;
  return p.order_pay;
}

/**
 * One person under a job: empty = the job's pay ("לפי התפקיד"); a number =
 * their own pay for this job. Saving changes only this part of their pay.
 */
function PersonRate({
  employee,
  part,
  jobPay,
  shownPay,
  onSaved,
}: {
  employee: PayrollEmployeeView;
  part: PayPart;
  jobPay: PayValues;
  /** The job's pay as typed now (unsaved too), shown as the placeholder. */
  shownPay: PayValues;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const current = payValuesOf(employee.current);
  // An empty folding rate means folding like the job, not pay of their own.
  const own = !samePart(current, jobPay, part) && !(part === "fold" && (current.fold_pay_rate ?? null) === null);
  const shown = own ? partValue(current, part) : null;
  const [value, setValue] = React.useState(shown === null ? "" : String(shown));
  const [busy, setBusy] = React.useState(false);
  const dirty = value.trim() !== (shown === null ? "" : String(shown));
  const fallback = partValue(shownPay, part) ?? (part === "fold" ? shownPay.pay_rate : null);

  async function save(pay: PayValues) {
    setBusy(true);
    try {
      const folds = employee.work_types.includes("folder");
      await sendJson("/api/staff/payroll/rates", "PUT", {
        employee_id: employee.id,
        pay_type: pay.pay_rate !== null ? (pay.pay_type ?? "per_shift") : null,
        pay_rate: pay.pay_rate,
        responsibility_pay: employee.paysResponsibility ? pay.responsibility_pay : null,
        ...(employee.paysOrders ? { order_pay: pay.order_pay } : {}),
        ...(folds ? { fold_pay_type: pay.fold_pay_rate != null ? (pay.fold_pay_type ?? "per_shift") : null, fold_pay_rate: pay.fold_pay_rate ?? null } : {}),
      });
      toast({ title: T.saved, variant: "success" });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    if (value.trim() === "") return void save(withPart(current, jobPay, part));
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return toast({ title: "כתבו סכום 0 ומעלה", variant: "error" });
    const type = (part === "fold" ? jobPay.fold_pay_type ?? jobPay.pay_type : jobPay.pay_type) ?? current.pay_type ?? "per_shift";
    const pay: PayValues =
      part === "pickup"
        ? { ...current, pay_type: type, pay_rate: n }
        : part === "fold"
          ? { ...current, fold_pay_type: type, fold_pay_rate: n }
          : part === "responsibility"
            ? { ...current, responsibility_pay: n }
            : { ...current, order_pay: n };
    void save(pay);
  }

  return (
    <div className="flex min-h-11 items-center justify-between gap-2 text-sm">
      <span className="min-w-0 truncate ps-6 text-muted-foreground">{employee.full_name}</span>
      <span className="flex shrink-0 items-center gap-2">
        <span className="flex items-center gap-1">
          ₪
          <input
            type="number"
            inputMode="decimal"
            min={0}
            dir="ltr"
            value={value}
            placeholder={fallback === null ? "" : String(fallback)}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => dirty && !busy && submit()}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            disabled={busy}
            aria-label={`שכר של ${employee.full_name} (ריק = לפי התפקיד)`}
            title="ריק = לפי התפקיד"
            className={cn("h-9 w-20 rounded-lg border border-border bg-white text-center tabular-nums", own && "font-medium text-foreground")}
          />
        </span>
      </span>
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
            onBlur={() => dirty && !busy && void save()}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            disabled={busy}
            aria-label="תקציב לשבוע"
            className="h-10 w-20 rounded-lg border border-border bg-white text-center tabular-nums"
          />
        </span>
      )}
    </div>
  );
}
