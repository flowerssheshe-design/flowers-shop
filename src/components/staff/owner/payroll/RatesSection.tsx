"use client";

import * as React from "react";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { sendJson, useStaffJson } from "@/components/staff/owner/shared";
import {
  defaultPayFor,
  followersToUpdate,
  parsePayDefaults,
  payValuesOf,
  withPart,
  type PayDefaults,
  type PayPart,
  type PayValues,
} from "@/lib/staff/pay-defaults";
import { Box, Muted } from "@/components/staff/ui/kit";
import { T } from "@/lib/staff/labels";
import { cn } from "@/lib/utils";
import type { PayrollEmployeeView, PayrollResponse } from "@/lib/staff/owner/pay-summary";
import { Chevron, Head, SOFT_FIELD } from "./FlowParts";

/** Adult minimum wage per hour in Israel, from 1.4.2026. Only a quiet note; it never blocks saving. */
const ADULT_MIN_HOURLY = 35.4;

const OWN_HINT = "סכום אחר לעובד. ריק = לפי התפקיד";

const DEFAULTS_URL = "/api/staff/payroll/defaults";

type RateType = "per_shift" | "hourly";
type Rate = { pay_type: RateType; pay_rate: number };
/** How a save ended: the reason it failed, or how many workers' pay it also changed. */
type SaveResult = { error: string | null; updated?: number };
type Pays = Record<string, PayValues>;
/** What is saved: the pay per job, and each person's own columns (pickup, folding, weekly, per order). */
type Saved = { defaults: PayDefaults | null; pays: Pays };

const PAY_KEYS = ["pay_type", "pay_rate", "responsibility_pay", "order_pay", "fold_pay_type", "fold_pay_rate"] as const;

const paysOf = (data: PayrollResponse): Pays => Object.fromEntries(data.employees.map((e) => [e.id, payValuesOf(e.current)]));

/** The pay per job as it is saved right now. */
async function readDefaults(): Promise<PayDefaults> {
  const res = await fetch(DEFAULTS_URL, { cache: "no-store" }).catch(() => {
    throw new Error(T.networkError);
  });
  const body = (await res.json().catch(() => null)) as { defaults?: unknown; error?: unknown } | null;
  if (!res.ok || !body?.defaults) throw new Error(typeof body?.error === "string" ? body.error : T.saveError);
  return parsePayDefaults(body.defaults);
}

/**
 * The saved pay and its two ways to change. Saves run one after the other, and
 * each one changes only its own part of the newest saved values, so two quick
 * saves never undo each other. Answers from the server are taken only when no
 * save is waiting.
 */
function useSavedPay(data: PayrollResponse, onChanged: () => void) {
  const { data: loaded, error, reload } = useStaffJson<{ defaults: PayDefaults }>(DEFAULTS_URL);
  const live = React.useRef<Saved>({ defaults: loaded?.defaults ?? null, pays: paysOf(data) });
  const [saved, setSaved] = React.useState<Saved>(live.current);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const waiting = React.useRef(0);

  const update = React.useCallback((patch: Partial<Saved>) => {
    live.current = { ...live.current, ...patch };
    setSaved(live.current);
  }, []);

  React.useEffect(() => {
    if (loaded && waiting.current === 0) update({ defaults: loaded.defaults });
  }, [loaded, update]);
  React.useEffect(() => {
    if (waiting.current === 0) update({ pays: paysOf(data) });
  }, [data, update]);

  /** Runs `task` after the saves before it. It returns how many workers it also changed. */
  function enqueue(task: () => Promise<number>): Promise<SaveResult> {
    waiting.current += 1;
    const run = queue.current.then(async (): Promise<SaveResult> => {
      try {
        return { error: null, updated: await task() };
      } catch (e) {
        return { error: e instanceof Error ? e.message : T.saveError };
      } finally {
        waiting.current -= 1;
        if (waiting.current === 0) {
          void reload();
          onChanged();
        }
      }
    });
    queue.current = run;
    return run;
  }

  const saveDefaults = (patch: (d: PayDefaults) => PayDefaults) =>
    enqueue(async () => {
      // Read again first: the page may show a kept answer, or the other owner may have saved.
      const before = await readDefaults();
      const r = await sendJson<{ updated: number; defaults: unknown }>(DEFAULTS_URL, "PUT", patch(before));
      const after = parsePayDefaults(r.defaults);
      // The server moved everyone who follows the job; the same here, for the next save of one of them.
      const pays = { ...live.current.pays };
      const people = data.employees.map((e) => ({ ...e, pay: pays[e.id] ?? payValuesOf(e.current) }));
      for (const m of followersToUpdate(people, before, after)) pays[m.id] = m.pay;
      update({ defaults: after, pays });
      return r.updated;
    });

  const savePay = (e: PayrollEmployeeView, patch: (pay: PayValues, job: PayValues) => PayValues) =>
    enqueue(async () => {
      const { defaults, pays } = live.current;
      if (!defaults) throw new Error(T.saveError);
      const before = pays[e.id] ?? payValuesOf(e.current);
      const pay = patch(before, defaultPayFor(e, defaults));
      // The same pay as now (for example the job's amount typed by hand): nothing to write.
      if (PAY_KEYS.every((k) => (pay[k] ?? null) === (before[k] ?? null))) return 0;
      const folds = e.work_types.includes("folder");
      await sendJson("/api/staff/payroll/rates", "PUT", {
        employee_id: e.id,
        pay_type: pay.pay_rate !== null ? (pay.pay_type ?? "per_shift") : null,
        pay_rate: pay.pay_rate,
        responsibility_pay: e.paysResponsibility ? pay.responsibility_pay : null,
        ...(e.paysOrders ? { order_pay: pay.order_pay } : {}),
        ...(folds ? { fold_pay_type: pay.fold_pay_rate != null ? (pay.fold_pay_type ?? "per_shift") : null, fold_pay_rate: pay.fold_pay_rate ?? null } : {}),
      });
      update({ pays: { ...live.current.pays, [e.id]: pay } });
      return 0;
    });

  return { saved, error, saveDefaults, savePay };
}

type SavedPay = ReturnType<typeof useSavedPay>;

/**
 * "קביעת שכר" (owner, 2026-12-09/19/28): pay is set once per job, per shift or
 * per hour. Each job opens to the people who do it: everyone follows the
 * job's pay unless given an amount of their own.
 */
export function RatesSection({ data, onChanged }: { data: PayrollResponse; onChanged: () => void }) {
  const { saved, error, saveDefaults, savePay } = useSavedPay(data, onChanged);
  return (
    <div className="flex flex-col gap-2">
      <Head end="נשמר לבד">שכר לפי תפקיד</Head>
      <Box className="py-0.5">
        {saved.defaults ? (
          <Jobs people={data.employees} d={saved.defaults} pays={saved.pays} saveDefaults={saveDefaults} savePay={savePay} />
        ) : (
          <Muted className="py-3">{error ?? "טוען…"}</Muted>
        )}
      </Box>
    </div>
  );
}

/** The amount and unit of one row; `job*` is what an empty row follows. */
type RowPay = {
  rate: number | null;
  /** Left out for a job with one fixed unit. */
  type?: RateType | null;
  jobRate?: number | null;
  jobType?: RateType | null;
  /** The fixed unit shown in the place of the choice. */
  unit?: string;
  /** The job has an amount but this person's pay is still empty: they don't get it yet. */
  missing?: boolean;
  onSave: (next: Rate | null) => Promise<SaveResult>;
};

const countOf = (n: number) => (n === 0 ? "אין עובדים" : n === 1 ? "עובד אחד" : `${n} עובדים`);

/** A job's name and who does it; opens the private amounts. */
function JobHead({ label, sub, open, onToggle }: { label: string; sub: React.ReactNode; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-[54px] w-full min-w-0 flex-1 items-center gap-2 text-start">
      <Chevron open={open} />
      <span className="min-w-0 break-words text-[15px] font-medium leading-5">
        {label}
        <span className="block text-xs font-normal leading-[18px] text-muted-foreground">{sub}</span>
      </span>
    </button>
  );
}

function Jobs({
  people,
  d,
  pays,
  saveDefaults,
  savePay,
}: {
  people: PayrollEmployeeView[];
  d: PayDefaults;
  pays: Pays;
  saveDefaults: SavedPay["saveDefaults"];
  savePay: SavedPay["savePay"];
}) {
  const [open, setOpen] = React.useState<string | null>(null);
  const withWork = (w: string) => people.filter((e) => e.work_types.includes(w));
  const withRole = (r: string) => people.filter((e) => e.roles.includes(r));

  const job = (key: string, label: string, pay: RowPay, members: PayrollEmployeeView[], personPay: (e: PayrollEmployeeView) => RowPay) => {
    const isOpen = open === key;
    const rows = members.map((e) => ({ e, pay: personPay(e) }));
    // Said while folded: who doesn't get the job's amount yet, or how many have their own.
    const without = rows.filter((x) => x.pay.missing).length;
    const own = rows.filter((x) => x.pay.rate !== null).length;
    const sub = (
      <>
        {countOf(members.length)}
        {without > 0 ? <span className="text-attention-ink"> · {without} בלי סכום</span> : own > 0 ? ` · ${own} פרטי` : ""}
      </>
    );
    return (
      <div key={key} className="border-t border-line first:border-t-0">
        <RateRow {...pay} label={label}>
          <JobHead label={label} sub={sub} open={isOpen} onToggle={() => setOpen(isOpen ? null : key)} />
        </RateRow>
        {isOpen && (
          <div className="pb-2">
            <Muted className="pb-1 ps-6 text-[13px]">{members.length === 0 ? "אין עובדים בתפקיד הזה" : OWN_HINT}</Muted>
            {rows.map(({ e, pay: mine }) => (
              <RateRow key={e.id} {...mine} label={`${label}, סכום פרטי ל${e.full_name} (ריק = לפי התפקיד)`}>
                <span className="min-w-0 flex-1 break-words ps-6 text-sm leading-tight">{e.full_name}</span>
              </RateRow>
            ))}
          </div>
        )}
      </div>
    );
  };

  /** A person's amount for a job kept in their own pay columns. */
  const ownPay =
    (part: PayPart, unit?: string) =>
    (e: PayrollEmployeeView): RowPay => {
      const pay = pays[e.id] ?? payValuesOf(e.current);
      const jobPay = defaultPayFor(e, d);
      const now = partRate(pay, part);
      // Folding with no rate anywhere is paid like the person's pickup.
      const jobOwn = partRate(jobPay, part);
      const jobRate = jobOwn ?? (part === "fold" ? partRate(pay, "pickup") : null);
      const own = now !== null && (now.pay_rate !== jobOwn?.pay_rate || now.pay_type !== jobOwn.pay_type);
      const typed = part === "pickup" || part === "fold";
      return {
        unit,
        rate: own ? (now?.pay_rate ?? null) : null,
        type: typed ? (own ? (now?.pay_type ?? null) : null) : undefined,
        jobRate: jobRate?.pay_rate ?? null,
        jobType: jobRate?.pay_type ?? null,
        missing: now === null && (jobOwn?.pay_rate ?? 0) > 0,
        onSave: (next) => savePay(e, (p, j) => (next ? withRate(p, part, next) : withPart(p, j, part))),
      };
    };

  const weekly = (key: "ops_manager" | "customer_manager" | "marketing" | "order_pay" | "courier", unit?: string): RowPay => ({
    rate: d[key] ?? null,
    unit,
    onSave: (next) => saveDefaults((x) => ({ ...x, [key]: next?.pay_rate ?? null })),
  });

  return (
    <div>
      {job(
        "seller",
        "מוכר בדוכן",
        {
          rate: d.seller?.pay_rate ?? null,
          type: d.seller?.pay_type ?? null,
          onSave: (next) => saveDefaults((x) => ({ ...x, seller: next })),
        },
        // The ops manager may stand at a stall too.
        people.filter((e) => e.work_types.includes("stall_seller") || e.roles.includes("ops_manager")),
        (e) => ({
          rate: d.seller_own?.[e.id]?.pay_rate ?? null,
          type: d.seller_own?.[e.id]?.pay_type ?? null,
          jobRate: d.seller?.pay_rate ?? null,
          jobType: d.seller?.pay_type ?? null,
          onSave: (next) => saveDefaults((x) => ({ ...x, seller_own: withOwn(x.seller_own, e.id, next) })),
        }),
      )}
      {job(
        "driver",
        "איסוף מהספק",
        {
          rate: d.driver?.pay_rate ?? null,
          type: d.driver?.pay_type ?? null,
          onSave: (next) => saveDefaults((x) => ({ ...x, driver: next })),
        },
        withWork("supply_runner"),
        ownPay("pickup"),
      )}
      {job(
        "folder",
        "מקפל דוכנים",
        {
          rate: d.folder?.pay_rate ?? null,
          type: d.folder?.pay_type ?? null,
          jobRate: d.driver?.pay_rate ?? null,
          jobType: d.driver?.pay_type ?? null,
          onSave: (next) => saveDefaults((x) => ({ ...x, folder: next })),
        },
        withWork("folder"),
        ownPay("fold"),
      )}
      {job("courier", "שליח", weekly("courier", "לשישי"), withWork("courier"), (e) => ({
        unit: "לשישי",
        rate: d.courier_own?.[e.id] ?? null,
        jobRate: d.courier ?? null,
        onSave: (next) => saveDefaults((x) => ({ ...x, courier_own: withOwn(x.courier_own, e.id, next?.pay_rate ?? null) })),
      }))}
      {job("ops", "אחראי תפעול", weekly("ops_manager", "לשבוע"), withRole("ops_manager"), ownPay("responsibility", "לשבוע"))}
      {/* Chosen on the team page; an owner in this job is not paid. */}
      {job("cm", "אחראי הזמנות", weekly("customer_manager", "לשבוע"), withRole("customer_manager"), ownPay("responsibility", "לשבוע"))}
      {withRole("marketing").length > 0 && job("marketing", "שיווק", weekly("marketing", "לשבוע"), withRole("marketing"), ownPay("responsibility", "לשבוע"))}
      {/* Every worker has a link of their own (owner, 2026-12-28). */}
      {job("link", "הקישור האישי", weekly("order_pay", "להזמנה"), people, ownPay("order", "להזמנה"))}
    </div>
  );
}

/** The amounts of their own with one person's changed; null = follows the job again. */
function withOwn<V>(own: Record<string, V> | null | undefined, id: string, value: V | null): Record<string, V> {
  const { [id]: _old, ...rest } = own ?? {};
  return value === null ? rest : { ...rest, [id]: value };
}

/** What one part of a person's pay holds, or null (weekly and per-order parts have no unit choice). */
function partRate(p: PayValues, part: PayPart): Rate | null {
  const [rate, type] =
    part === "pickup"
      ? [p.pay_rate, p.pay_type]
      : part === "fold"
        ? [p.fold_pay_rate, p.fold_pay_type]
        : [part === "responsibility" ? p.responsibility_pay : p.order_pay, null];
  return rate === null || rate === undefined ? null : { pay_rate: rate, pay_type: type ?? "per_shift" };
}

function withRate(p: PayValues, part: PayPart, r: Rate): PayValues {
  if (part === "pickup") return { ...p, ...r };
  if (part === "fold") return { ...p, fold_pay_type: r.pay_type, fold_pay_rate: r.pay_rate };
  return part === "responsibility" ? { ...p, responsibility_pay: r.pay_rate } : { ...p, order_pay: r.pay_rate };
}

type Draft = { text: string; type: RateType };
type Status = { kind: "idle" | "saving" | "saved" | "invalid" } | { kind: "failed"; reason: string };

/** A pause in typing this long saves the amount. */
const TYPING_PAUSE_MS = 800;

/**
 * One amount, with its unit. It saves by itself: the unit at once, the amount
 * after a pause in typing, on Enter and on leaving the field. What is typed
 * stays until it is saved, also when the page refreshes underneath or a save
 * fails. An emptied field is saved only on leaving it, since it is usually the
 * middle of typing a new amount.
 */
function RateRow({ rate, type, jobRate = null, jobType = null, unit, missing, onSave, label, children }: RowPay & { label: string; children: React.ReactNode }) {
  const { toast } = useToast();
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [status, setStatus] = React.useState<Status>({ kind: "idle" });
  /** Workers whose pay the last save also changed. */
  const [updated, setUpdated] = React.useState(0);
  const latest = React.useRef<Draft | null>(null);
  /** The save on its way, so the same value is not sent twice. */
  const sending = React.useRef<{ key: string } | null>(null);
  /** Saved while the field is still being edited. */
  const settled = React.useRef<string | null>(null);
  /** The browser holds letters that are not a number (it reports them as empty). */
  const unreadable = React.useRef(false);
  const focused = React.useRef(false);
  const mounted = React.useRef(true);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const hasType = type !== undefined;
  const followed: RateType = jobType ?? "per_shift";
  const shown: Draft = draft ?? { text: rate === null ? "" : String(rate), type: type ?? followed };
  const keyOf = (x: Draft) => (x.text.trim() === "" ? "" : `${hasType ? x.type : ""}:${Math.round(Number(x.text) * 100) / 100}`);
  const savedKey = rate === null ? "" : keyOf({ text: String(rate), type: type ?? followed });

  function put(next: Draft | null) {
    latest.current = next;
    if (next === null) settled.current = null;
    setDraft(next);
  }

  function edit(next: Draft) {
    put(next);
    setStatus({ kind: "idle" });
    setUpdated(0);
  }

  async function send(key: string, value: Rate | null, from: Draft | null) {
    const mine = { key };
    sending.current = mine;
    setStatus({ kind: "saving" });
    const r = await onSave(value);
    if (sending.current !== mine) return; // a newer value was sent after this one
    sending.current = null;
    if (r.error !== null) {
      if (mounted.current) setStatus({ kind: "failed", reason: r.error });
      else toast({ title: `לא נשמר: ${label}`, description: r.error, variant: "error" });
      return;
    }
    setUpdated(r.updated ?? 0);
    if (latest.current !== from) {
      settled.current = key; // typed on meanwhile; that is saved next
      return;
    }
    setStatus({ kind: "saved" });
    if (focused.current && from) settled.current = key;
    else put(null);
  }

  function commit() {
    clearTimeout(timer.current);
    const x = latest.current;
    if (!x) return;
    const n = Number(x.text);
    if (unreadable.current || !Number.isFinite(n) || n < 0 || n > 100000) return setStatus({ kind: "invalid" });
    const key = keyOf(x);
    if (key !== (sending.current?.key ?? settled.current ?? savedKey)) {
      return void send(key, key === "" ? null : { pay_type: x.type, pay_rate: Math.round(n * 100) / 100 }, x);
    }
    if (sending.current) return void setStatus({ kind: "saving" });
    // Nothing to save. A unit chosen before its amount stays on screen.
    if (!focused.current && (key !== "" || settled.current !== null || x.type === followed)) put(null);
    setStatus((o) => (o.kind === "saved" ? o : { kind: "idle" }));
  }

  // Closing the job or leaving the tab on a phone may remove the row without leaving the field first.
  const commitRef = React.useRef(commit);
  React.useEffect(() => {
    commitRef.current = commit;
  });
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      focused.current = false;
      commitRef.current();
    };
  }, []);
  React.useEffect(() => {
    if (status.kind !== "saved") return;
    const t = setTimeout(() => setStatus((o) => (o.kind === "saved" ? { kind: "idle" } : o)), 3000);
    return () => clearTimeout(t);
  }, [status]);

  const empty = shown.text.trim() === "";
  const bad = status.kind === "failed" || status.kind === "invalid";
  const linkBtn = "inline-flex min-h-11 items-center px-1 text-sm font-medium text-foreground underline underline-offset-2";

  return (
    <div>
      {/* The amount and its unit read as one, "₪35 לשעה", in the same columns on every row. */}
      <div className="flex min-h-12 items-center justify-between gap-2">
        {children}
        <span className="flex shrink-0 items-center gap-1">
          <span aria-hidden="true">₪</span>
          <span className="relative">
            <input
              type="number"
              inputMode="decimal"
              enterKeyHint="done"
              min={0}
              step="any"
              dir="ltr"
              value={shown.text}
              placeholder={jobRate !== null && !missing && (!hasType || shown.type === followed) ? String(jobRate) : undefined}
              onFocus={() => {
                focused.current = true;
              }}
              onChange={(e) => {
                unreadable.current = e.target.validity.badInput;
                edit({ text: e.target.value, type: shown.type });
                clearTimeout(timer.current);
                if (e.target.value.trim() !== "") timer.current = setTimeout(() => commitRef.current(), TYPING_PAUSE_MS);
              }}
              onBlur={(e) => {
                focused.current = false;
                unreadable.current = e.target.validity.badInput;
                commit();
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              aria-label={unit ? `${label}, ${unit}` : label}
              aria-invalid={bad || undefined}
              className={cn(SOFT_FIELD, "w-[3.75rem] px-1 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none", bad && "border-attention")}
            />
            {/* Inside the field, so nothing moves when it comes and goes. */}
            <span role="status" className="pointer-events-none absolute end-1 top-1">
              {status.kind === "saving" ? (
                <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
              ) : status.kind === "saved" ? (
                <Check className="size-3.5 text-success" aria-hidden="true" />
              ) : null}
              <span className="sr-only">{status.kind === "saving" ? "שומר" : status.kind === "saved" ? "נשמר" : ""}</span>
            </span>
          </span>
          {hasType ? (
            <span className="relative">
              <select
                value={shown.type}
                onChange={(e) => {
                  edit({ text: shown.text, type: e.target.value as RateType });
                  commit();
                }}
                aria-label={`${label}: למשמרת או לשעה`}
                className={cn("h-11 w-[5.25rem] cursor-pointer appearance-none rounded-lg bg-transparent pe-3.5 ps-0.5 text-[15px]", empty && "text-muted-foreground")}
              >
                <option value="per_shift">למשמרת</option>
                <option value="hourly">לשעה</option>
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-0 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            </span>
          ) : (
            <span className={cn("w-[5.25rem] ps-0.5 text-base", empty && "text-muted-foreground")}>{unit}</span>
          )}
        </span>
      </div>
      {status.kind === "failed" && (
        <div role="alert" className="flex flex-wrap items-center justify-end gap-x-2 text-sm text-attention-ink">
          <span>לא נשמר. {status.reason}</span>
          <button type="button" onClick={() => (latest.current ? commit() : void send("", null, null))} className={linkBtn}>
            לנסות שוב
          </button>
        </div>
      )}
      {status.kind === "invalid" && (
        <div role="alert" className="pb-2 text-end text-sm text-attention-ink">
          כתבו מספר בין 0 ל-<bdi>100,000</bdi>
        </div>
      )}
      {missing && empty && status.kind === "idle" && (
        <div className="flex flex-wrap items-center justify-end gap-x-2 text-sm text-muted-foreground">
          <span>עוד לא מקבל את סכום התפקיד</span>
          <button type="button" onClick={() => void send("", null, latest.current)} className={linkBtn}>
            לתת לו <bdi>₪{jobRate}</bdi>
          </button>
        </div>
      )}
      {updated > 0 && (
        <Muted className="pb-2 text-end text-xs">{updated === 1 ? "השכר עודכן גם לעובד אחד, מהשבוע" : `השכר עודכן גם ל-${updated} עובדים, מהשבוע`}</Muted>
      )}
      {hasType && empty && rate === null && !missing && shown.type !== followed && <Muted className="pb-2 text-end text-xs">עכשיו כתבו סכום</Muted>}
      {hasType && !empty && shown.type === "hourly" && Number(shown.text) < ADULT_MIN_HOURLY && (
        <Muted className="pb-2 text-end text-xs">
          מתחת לשכר המינימום למבוגר (<bdi>{ADULT_MIN_HOURLY.toFixed(2)} ₪</bdi>)
        </Muted>
      )}
    </div>
  );
}
