"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { T } from "@/lib/staff/labels";
import { W } from "@/lib/staff/work/labels";
import { api, formatDate, useStaffData } from "@/lib/staff/work/client";
import { checkPinChangeInput } from "@/lib/staff/work/pin-change";
import { ErrorBlock, LoadingBlock } from "./common";
import { FridayRequest } from "./FridayRequest";
import { DEMO_LINK, MyLinkCard, linkMoney } from "./MyLinkCard";
import { MyPayCard, type FridayPay } from "./MyPayCard";
import type { Payout } from "@/lib/staff/payout";
import type { MyLinkResponse } from "@/lib/staff/marketing/link-stats";
import { SHIFT_TYPE_LABELS } from "@/lib/staff/ops/labels";
import { FoldRow, PartLine } from "@/components/staff/owner/payroll/FlowParts";
import { Box, Line, Muted, ils } from "@/components/staff/ui/kit";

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
  earnings: { week: EarningsView; month: EarningsView } | null;
  /** Money really paid to me this calendar month. Null before migration 046. */
  paidThisMonth?: { total: number; payments: { id: string; week_start: string; amount: number; paid_at: string }[] } | null;
  /** What this Friday is worth. */
  friday?: FridayPay | null;
  /** How I want to be paid. Null before migration 066. */
  payout?: Payout | null;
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
  return s.stall_name ?? SHIFT_TYPE_LABELS[s.shift_type] ?? (s.shift_type === "courier" ? "משלוחים" : "");
}

/** Hours as one left-to-right piece, so "07:00–09:00" never flips in Hebrew text. */
function Hours({ s }: { s: ShiftView }) {
  if (!s.start_time) return null; // the courier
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

/** Where the work of a shift is done in the app. */
const TOOL: Record<string, { href: string; label: string }> = {
  stall: { href: "/staff/stall", label: "לדוכן שלי" },
  supply: { href: "/staff/supply", label: "לאיסוף" },
  fold: { href: "/staff/supply", label: "לפירוק הדוכנים" },
  courier: { href: "/staff/deliveries", label: "למשלוחים" },
};

/**
 * "אזור אישי", every worker's first screen (owner, 2026-12-28), also in a week off:
 * the next shift (on the day itself, with a button to it), asking to work on a
 * Friday, then one surface with the money, the hours and the link; each line opens in place.
 * `demo`: the owner looking at it as a worker, with made-up data and no requests.
 */
export function MyAreaView({ demo = false }: { demo?: boolean }) {
  const { data: mine, error, loading, reload } = useStaffData<Summary>(demo ? null : "/api/staff/me/summary");
  const { data: myLink } = useStaffData<MyLinkResponse>(demo ? null : "/api/staff/me/link");
  const link = demo ? DEMO_LINK : myLink;
  const [open, setOpen] = useState<string | null>(null);
  const data = demo ? DEMO_SUMMARY : mine;

  if (!data) return loading || !error ? <LoadingBlock /> : <ErrorBlock text={error} onRetry={() => void reload()} />;

  const paid = data.paidThisMonth ?? null;
  const thisWeek = data.shifts.thisWeek;
  const nextWeek = data.shifts.nextWeek;
  // The next shifts: every shift of the next work day (a driver who also folds has two).
  const coming = [...thisWeek, ...nextWeek].filter((x) => x.work_date >= data.today);
  const nextDay = coming[0]?.work_date ?? null;
  const nextShifts = coming.filter((x) => x.work_date === nextDay);
  const tools = nextDay === data.today ? Array.from(new Set(nextShifts.map((s) => TOOL[s.shift_type]).filter(Boolean))) : [];
  const row = (key: string) => ({ open: open === key, onToggle: () => setOpen(open === key ? null : key) });

  return (
    <div className="flex flex-col gap-5 lg:max-w-2xl">
      <section aria-label="המשמרת הבאה" className="px-1">
        {nextDay ? (
          <>
            <Muted>{nextDay === data.today ? "עובדים היום" : "המשמרת הבאה"}</Muted>
            <div className="text-2xl font-medium leading-8">{formatDate(nextDay)}</div>
            {nextShifts.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 text-[15px]">
                <span className="min-w-0 truncate text-muted-foreground">{shiftJob(s)}</span>
                <Hours s={s} />
              </div>
            ))}
            {tools.map((t) => (
              <Link key={t.label} href={t.href} className="mt-3 flex min-h-14 items-center justify-center rounded-xl bg-primary text-lg font-medium text-white">
                {t.label}
              </Link>
            ))}
          </>
        ) : (
          <div className="text-muted-foreground">אין לך משמרת בשבועיים הקרובים</div>
        )}
      </section>

      {data.friday && <MyPayCard pay={data.friday} link={linkMoney(link)} payout={data.payout ?? null} demo={demo} onSaved={() => void reload(true)} />}

      <FridayRequest demo={demo} />

      <Box className="py-0.5">
        {!data.isOwner && (
          <FoldRow title="שולם לי החודש" end={paid ? ils(paid.total) : "—"} {...(paid && paid.payments.length > 0 ? row("paid") : {})}>
            {paid?.payments.map((p) => (
              <PartLine key={p.id} name={`על השבוע של ${dayMonth(p.week_start)}`} amount={ils(p.amount)} />
            ))}
          </FoldRow>
        )}
        <FoldRow title="השעות שלי החודש" sub={`השבוע ${hoursText(data.hours.week)}`} end={hoursText(data.hours.month)} {...row("shifts")}>
          <ShiftRows label="השבוע" shifts={thisWeek} today={data.today} />
          <ShiftRows label="השבוע הבא" shifts={nextWeek} today={data.today} />
        </FoldRow>
        <MyLinkCard data={link} demo={demo} />
        {!demo && (
          <FoldRow title="הקוד שלי לכניסה" {...row("pin")}>
            <PinChange />
          </FoldRow>
        )}
      </Box>
      {data.isOwner && <Muted className="px-1">{W.ownerNoPay}</Muted>}
    </div>
  );
}

const DEMO_SUMMARY: Summary = {
  isOwner: false,
  today: "2027-01-01",
  week: { start: "2026-12-27", end: "2027-01-02" },
  pay: null,
  earnings: null,
  friday: { weekStart: "2026-12-27", work: 175, responsibility: 0, extras: 0, hasShift: true, paid: 0 },
  payout: { method: "bit", note: null },
  paidThisMonth: {
    total: 340,
    payments: [
      { id: "1", week_start: "2026-12-13", amount: 170, paid_at: "2026-12-20T10:00:00Z" },
      { id: "2", week_start: "2026-12-20", amount: 170, paid_at: "2026-12-27T10:00:00Z" },
    ],
  },
  hours: { week: 5, month: 15 },
  shifts: {
    thisWeek: [{ id: "s", work_date: "2027-01-01", start_time: "09:00", end_time: "14:00", shift_type: "stall", stall_name: "דוכן לדוגמה", notes: null, hours: 5 }],
    nextWeek: [],
  },
};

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
