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

/** One shift as a short line: "שישי 12.12 · 08:00–14:00 · דוכן 1". */
function shiftLine(s: ShiftView): string {
  return [formatDate(s.work_date), `${s.start_time}–${s.end_time}`, s.stall_name].filter(Boolean).join(" · ");
}

function ShiftLines({ label, shifts, today }: { label: string; shifts: ShiftView[]; today: string }) {
  return (
    <div className="py-1">
      <Muted>{label}</Muted>
      {shifts.length === 0 ? (
        <div className="text-muted-foreground">אין משמרת</div>
      ) : (
        shifts.map((s) => (
          <div key={s.id} className={s.work_date < today ? "text-muted-foreground" : undefined} dir="rtl">
            {shiftLine(s)}
            {s.work_date === today && <span className="ms-1 font-medium">· היום</span>}
          </div>
        ))
      )}
    </div>
  );
}

/**
 * The personal area, minimal (owner, 2026-12-09): one line per thing, opened
 * on tap. Pay (what was paid and the hours), my shifts, my link, the PIN.
 */
export function MyAreaView() {
  const { data, error, loading, reload } = useStaffData<Summary>("/api/staff/me/summary");

  if (loading && !data) return <LoadingBlock />;
  if (error && !data) return <ErrorBlock text={error} onRetry={() => void reload()} />;
  if (!data) return null;

  const paid = data.paidThisMonth ?? null;
  const thisWeek = data.shifts.thisWeek;
  const nextWeek = data.shifts.nextWeek;
  const upcoming = thisWeek.find((x) => x.work_date >= data.today) ?? null;
  const shiftSummary = upcoming
    ? `השבוע: ${formatDate(upcoming.work_date)}`
    : nextWeek.length > 0
      ? `הבא: ${formatDate(nextWeek[0].work_date)}`
      : "אין משמרת";

  return (
    <div className="flex flex-col gap-2.5">
      <Fold
        title="שכר"
        summary={
          data.isOwner
            ? `${hoursText(data.hours.month)} שעות החודש`
            : `${paid ? formatILS(paid.total) : "—"} · ${hoursText(data.hours.month)} שעות`
        }
      >
        <Line>
          <span>שעות השבוע</span>
          <b className="font-medium tabular-nums">{hoursText(data.hours.week)}</b>
        </Line>
        <Line>
          <span>שעות החודש</span>
          <b className="font-medium tabular-nums">{hoursText(data.hours.month)}</b>
        </Line>
        {data.isOwner ? (
          <Muted className="pt-1">{W.ownerNoPay}</Muted>
        ) : paid === null ? (
          <Muted className="pt-1">עוד אין נתוני תשלום.</Muted>
        ) : paid.payments.length === 0 ? (
          <Muted className="pt-1">עוד לא שולם לך החודש.</Muted>
        ) : (
          paid.payments.map((p) => (
            <Line key={p.id}>
              <span>
                שולם {new Date(p.paid_at).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric" })}
              </span>
              <b className="font-medium tabular-nums">{formatILS(p.amount)}</b>
            </Line>
          ))
        )}
      </Fold>

      <Fold title="המשמרות שלי" summary={shiftSummary}>
        <ShiftLines label="השבוע" shifts={thisWeek} today={data.today} />
        <ShiftLines label="השבוע הבא" shifts={nextWeek} today={data.today} />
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
