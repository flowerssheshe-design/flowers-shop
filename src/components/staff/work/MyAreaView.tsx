"use client";

import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatILS } from "@/lib/utils";
import { SITE_URL } from "@/lib/constants";
import { copyText } from "@/lib/copy-text";
import { T } from "@/lib/staff/labels";
import { W } from "@/lib/staff/work/labels";
import { api, formatDate, useStaffData } from "@/lib/staff/work/client";
import { checkPinChangeInput } from "@/lib/staff/work/pin-change";
import { ErrorBlock, LoadingBlock } from "./common";
import { SHIFT_TYPE_LABELS } from "@/lib/staff/ops/labels";
import { Fold, Line, Muted } from "@/components/staff/ui/kit";

type ShiftView = {
  id: string;
  work_date: string;
  start_time: string;
  end_time: string;
  shift_type: string;
  stall_name: string | null;
  notes: string | null;
  hours: number;
};

type EarningsView = {
  hours: number;
  shifts: number;
  deliveries: number;
  amount: number;
  fromBudget: number;
  fromResponsibility?: number;
  /** One-off payments (bonus) included in amount. */
  fromEntries?: number;
  /** Completed website orders through my own link. */
  orders?: number;
};

type Summary = {
  isOwner: boolean;
  today: string;
  week: { start: string; end: string };
  pay: { pay_type: string | null; pay_rate: number | null; responsibility_pay?: number | null; order_pay?: number | null } | null;
  /** My own link to share (migration 060), or null. */
  myLink?: { slug: string } | null;
  earnings: { week: EarningsView; month: EarningsView } | null;
  /** Money really paid to me this calendar month. Null before migration 046. */
  paidThisMonth?: { total: number; payments: { id: string; week_start: string; amount: number; paid_at: string }[] } | null;
  hours: { week: number; month: number };
  shifts: { thisWeek: ShiftView[]; nextWeek: ShiftView[] };
};

function hoursText(h: number) {
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
}

/** "25.12" */
const dayMonth = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric" });

/** What the shift is: the stall's name, or the job. */
function shiftJob(s: ShiftView): string {
  return s.stall_name ?? SHIFT_TYPE_LABELS[s.shift_type] ?? "";
}

/** Hours as one left-to-right piece, so "07:00–09:00" never flips in Hebrew text. */
function Hours({ s }: { s: ShiftView }) {
  return (
    <bdi dir="ltr" className="tabular-nums">
      {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}
    </bdi>
  );
}

function ShiftRows({ label, shifts, today }: { label: string; shifts: ShiftView[]; today: string }) {
  return (
    <div className="pt-1">
      <div className="pb-0.5 text-xs text-muted-foreground">{label}</div>
      {shifts.length === 0 ? (
        <div className="pb-1 text-muted-foreground">אין משמרת</div>
      ) : (
        shifts.map((s) => (
          <Line key={s.id} className={s.work_date < today ? "text-muted-foreground" : undefined}>
            <span className="min-w-0">
              {formatDate(s.work_date)}
              {s.work_date === today && <span className="ms-1.5 text-xs font-medium">היום</span>}
              <span className="block text-sm text-muted-foreground">{shiftJob(s)}</span>
            </span>
            <Hours s={s} />
          </Line>
        ))
      )}
    </div>
  );
}

/**
 * The personal area (owner, 2026-12-20): what matters at a glance on top (the
 * next shift, paid this month, hours), the details folded under it.
 */
export function MyAreaView() {
  const { data, error, loading, reload } = useStaffData<Summary>("/api/staff/me/summary");

  if (loading && !data) return <LoadingBlock />;
  if (error && !data) return <ErrorBlock text={error} onRetry={() => void reload()} />;
  if (!data) return null;

  const paid = data.paidThisMonth ?? null;
  const thisWeek = data.shifts.thisWeek;
  const nextWeek = data.shifts.nextWeek;
  // The next shifts: every shift of the next work day (a driver who also folds has two).
  const coming = [...thisWeek, ...nextWeek].filter((x) => x.work_date >= data.today);
  const nextDay = coming[0]?.work_date ?? null;
  const nextShifts = coming.filter((x) => x.work_date === nextDay);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="rounded-xl border border-border bg-card px-3.5 py-3">
        <div className="text-xs text-muted-foreground">המשמרת הבאה</div>
        {nextDay ? (
          <>
            <div className="mt-0.5 text-lg font-medium">
              {formatDate(nextDay)}
              {nextDay === data.today && <span className="ms-2 text-sm font-normal text-muted-foreground">היום</span>}
            </div>
            {nextShifts.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 text-[15px]">
                <span className="min-w-0 truncate text-muted-foreground">{shiftJob(s)}</span>
                <Hours s={s} />
              </div>
            ))}
          </>
        ) : (
          <div className="mt-0.5 text-muted-foreground">אין משמרת בשבועיים הקרובים</div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl bg-[#F1EEE6] px-3.5 py-3">
          <div className="text-xs text-muted-foreground">{data.isOwner ? "שעות השבוע" : "שולם החודש"}</div>
          <div className="mt-0.5 text-xl font-medium tabular-nums">
            {data.isOwner ? hoursText(data.hours.week) : paid ? formatILS(paid.total) : "—"}
          </div>
        </div>
        <div className="rounded-xl bg-[#F1EEE6] px-3.5 py-3">
          <div className="text-xs text-muted-foreground">שעות החודש</div>
          <div className="mt-0.5 text-xl font-medium tabular-nums">{hoursText(data.hours.month)}</div>
          {!data.isOwner && <div className="text-xs text-muted-foreground">השבוע {hoursText(data.hours.week)}</div>}
        </div>
      </div>

      {!data.isOwner && (
        <Fold title="תשלומים" summary={paid && paid.payments.length > 0 ? `${paid.payments.length} החודש` : undefined}>
          {paid === null ? (
            <Muted>עוד אין נתוני תשלום.</Muted>
          ) : paid.payments.length === 0 ? (
            <Muted>עוד לא שולם לך החודש.</Muted>
          ) : (
            paid.payments.map((p) => (
              <Line key={p.id}>
                <span className="min-w-0">
                  על השבוע של {dayMonth(p.week_start)}
                  <span className="block text-sm text-muted-foreground">שולם ב-{dayMonth(p.paid_at)}</span>
                </span>
                <b className="font-medium tabular-nums">{formatILS(p.amount)}</b>
              </Line>
            ))
          )}
        </Fold>
      )}
      {data.isOwner && <Muted className="px-1">{W.ownerNoPay}</Muted>}

      <Fold title="כל המשמרות">
        <ShiftRows label="השבוע" shifts={thisWeek} today={data.today} />
        <ShiftRows label="השבוע הבא" shifts={nextWeek} today={data.today} />
      </Fold>

      {data.myLink && (
        <Fold title="הקישור שלי" summary={`${data.earnings?.week.orders ?? 0} הזמנות השבוע`}>
          <MyLink slug={data.myLink.slug} orderPay={data.pay?.order_pay ?? null} />
        </Fold>
      )}

      <Fold title="שינוי קוד אישי">
        <PinChange />
      </Fold>
    </div>
  );
}

/** The employee changes their own login PIN. */
function PinChange() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    const input = { current_pin: current, new_pin: next, new_pin_confirm: confirm };
    const invalid = checkPinChangeInput(input);
    if (invalid) return setError(invalid);
    setBusy(true);
    try {
      await api("/api/staff/me/pin", { method: "POST", json: input });
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 8);
  const field = (id: string, label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete={autoComplete}
        dir="ltr"
        maxLength={8}
        className="h-12 text-lg tracking-widest"
        value={value}
        onChange={(e) => {
          set(digits(e.target.value));
          setDone(false);
        }}
      />
    </div>
  );

  return (
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-muted-foreground">4 עד 8 ספרות.</p>
        {field("pin-current", "הקוד הנוכחי", current, setCurrent, "current-password")}
        {field("pin-new", "קוד חדש", next, setNext, "new-password")}
        {field("pin-confirm", "הקוד החדש שוב", confirm, setConfirm, "new-password")}
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="text-sm font-medium text-primary">
            הקוד הוחלף. בכניסה הבאה הקלידו את הקוד החדש.
          </p>
        )}
        <Button type="submit" className="h-12 w-full" disabled={busy}>
          {busy ? T.saving : "שמירת קוד חדש"}
        </Button>
      </form>
  );
}

/** "הקישור שלי": the employee shares it, and orders through it are paid to them. */
function MyLink({ slug, orderPay }: { slug: string; orderPay: number | null }) {
  const url = `${SITE_URL.replace(/\/$/, "")}/go/${slug}`;
  const [copied, setCopied] = useState(false);

  async function share() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ url });
        return;
      } catch {
        // Closed the share sheet: nothing to do.
        return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(url)}`, "_blank", "noopener");
  }

  async function copy() {
    if (await copyText(url)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">
        מי שמזמין דרכו נספר לכם{orderPay ? `, ${formatILS(orderPay)} לכל הזמנה שהושלמה` : ""}.
      </p>
      <p dir="ltr" className="mt-3 break-all rounded-md bg-muted px-3 py-2 text-center font-medium">
        {url.replace(/^https?:\/\//, "")}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button className="h-11" onClick={() => void share()}>
          <Share2 className="h-4 w-4" aria-hidden="true" />
          שיתוף
        </Button>
        <Button variant="outline" className="h-11" onClick={() => void copy()}>
          <Copy className="h-4 w-4" aria-hidden="true" />
          {copied ? "הועתק" : "העתקה"}
        </Button>
      </div>
    </>
  );
}
