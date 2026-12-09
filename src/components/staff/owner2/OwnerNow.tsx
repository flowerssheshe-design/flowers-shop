"use client";

// The owner's "עכשיו" (demo board "בעלים ושותף" 1 and 2). Mid-week: the
// supplier order, the pay budget for Friday, and the week's numbers. On
// Friday: sold / brought, money in so far, the driver, and every stall.

import * as React from "react";
import Link from "next/link";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Pill, Quiet, Sheet, Warn, ils } from "@/components/staff/ui/kit";
import { opsFetch } from "@/lib/staff/ops/client";
import type { ScheduleData } from "@/lib/staff/ops/types";
import { T } from "@/lib/staff/labels";
import { fridayTeam, useJson, type PayData } from "@/components/staff/ops2/OpsWeek";

type SupplierLite = { week: { weekStart: string; supplierOrderAt: string }; supplierOrderedAt: string | null; lines: { final_qty: number }[] };
type ClosingLite = {
  stalls: {
    stall: { id: string; name: string };
    dropped: { at: string } | null;
    lines: { product_id: string; title: string; dropped: number; transfers_in: number; transfers_out: number; sold: number; orders: number }[];
    totals: { dropped: number; sold: number; orders: number };
    cashExpected: number;
  }[];
  digital?: Record<string, number>;
};
type SupplyLite = { stalls: { id: string; name: string; is_open?: boolean }[]; scheduled: Record<string, { name: string }[]>; marks?: { collected?: Record<string, string> } };
type MoneyLite = { payments: { week: { total: number; bit: number; paybox: number; cash: number } } };
type OrdersLite = { orders: { status: string }[] };

const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const short = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
};
function weekdayNow(): number {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", weekday: "short" }).format(new Date());
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(day);
}
function lockLabel(iso: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", weekday: "short" }).format(d);
  const time = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${DAYS[["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(day)] ?? ""} ${time}`;
}

/** `day`: the weekday the page loaded its data for (so the view matches it). */
export function OwnerNow({ day }: { day?: number }) {
  const today = day ?? weekdayNow();
  return today === 5 ? <FridayNow /> : <MidWeek day={today} />;
}

function MidWeek({ day }: { day: number }) {
  const { toast } = useToast();
  const sup = useJson<SupplierLite>("/api/staff/supplier");
  const sched = useJson<ScheduleData>("/api/staff/schedule");
  const pay = useJson<PayData>("/api/staff/schedule/pay");
  const orders = useJson<OrdersLite>("/api/staff/orders");
  const [edit, setEdit] = React.useState(false);
  const [amount, setAmount] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const team = sched.data ? fridayTeam(sched.data) : null;
  const slots = team ? team.stalls.length + 2 : 0;
  const filled = team ? team.stalls.filter((s) => s.people.length > 0).length + (team.driver ? 1 : 0) + (team.courier ? 1 : 0) : 0;
  const total = sup.data?.lines.reduce((a, l) => a + (l.final_qty || 0), 0) ?? 0;
  const siteOrders = orders.data?.orders.filter((o) => o.status !== "cancelled").length ?? null;
  const friday = sched.data ? team?.day : null;

  async function saveBudget() {
    if (!pay.data) return;
    setSaving(true);
    try {
      await opsFetch("/api/staff/schedule/pay", { method: "PUT", body: { week: pay.data.week, amount: Number(amount) || 0 } });
      toast({ title: "התקציב נשמר", variant: "success" });
      setEdit(false);
      void pay.reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <StaffPageHeader title="עכשיו" sub={`${DAYS[day]}${friday ? ` · לשישי ${short(friday)}` : ""}`} />
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        {sup.error && <Quiet>{sup.error}</Quiet>}
        {sup.data && (
          <Go href="/staff/supplier">
          <Box>
            <div className="flex items-center justify-between gap-2">
              <b className="font-medium">הזמנה לספק</b>
              {sup.data.supplierOrderedAt ? <Pill tone="ok">נשלחה ✓</Pill> : <Muted>ננעלת ב{lockLabel(sup.data.week.supplierOrderAt)}</Muted>}
            </div>
            <Muted className="mt-1">{total} זרים · לפי ההגדרה של כל זר</Muted>
            <span className="mt-1.5 inline-block py-2 text-sm underline underline-offset-2">לראות או לשנות</span>
          </Box>
          </Go>
        )}
        {pay.data && (
          <Box className="flex items-center justify-between gap-2">
            <div>
              <div>תקציב שכר לשישי</div>
              <Muted>{pay.data.allocated > 0 ? `חולקו ${ils(pay.data.allocated)}` : "כמו בשבוע שעבר"}</Muted>
            </div>
            <div className="flex items-center gap-3">
              <b className="text-lg font-medium">{pay.data.budget === null ? "לא נקבע" : ils(pay.data.budget)}</b>
              {!pay.data.closed && (
                <button
                  type="button"
                  className="min-h-11 text-sm underline underline-offset-2"
                  onClick={() => {
                    setAmount(pay.data?.budget === null ? "" : String(pay.data?.budget));
                    setEdit(true);
                  }}
                >
                  שנה
                </button>
              )}
            </div>
          </Box>
        )}
        <Muted className="mt-1">השבוע</Muted>
        <div className="grid grid-cols-2 gap-2.5">
          <Go href="/staff/orders">
            <Box>
              <Muted>הזמנות באתר ›</Muted>
              <b className="text-2xl font-medium">{siteOrders ?? "…"}</b>
            </Box>
          </Go>
          <Go href="/staff/schedule">
            <Box>
              <Muted>שובצו ›</Muted>
              <b className="text-2xl font-medium">{team ? `${filled} מתוך ${slots}` : "…"}</b>
            </Box>
          </Go>
        </div>
      </div>
      <Sheet open={edit} onClose={() => setEdit(false)} title="תקציב שכר לשישי">
        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-lg">
            ₪
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-label="תקציב"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && amount.trim() !== "" && !saving) void saveBudget();
              }}
              className="min-h-12 w-full rounded-[10px] border border-border bg-white px-3 text-center font-medium"
            />
          </label>
          <Muted>מנהל התפעול מחלק אותו בין העובדים של שישי. בשבוע הבא הוא מתחיל מהסכום הזה.</Muted>
          <Btn disabled={saving || amount.trim() === ""} onClick={() => void saveBudget()}>
            {saving ? "שומר…" : "שמור"}
          </Btn>
        </div>
      </Sheet>
    </>
  );
}

function FridayNow() {
  const closing = useJson<ClosingLite>("/api/staff/closing");
  const supply = useJson<SupplyLite>("/api/staff/supply");
  const money = useJson<MoneyLite>("/api/staff/money?weeks=1");
  const sched = useJson<ScheduleData>("/api/staff/schedule");
  const team = sched.data ? fridayTeam(sched.data) : null;

  const c = closing.data;
  const sold = c?.stalls.reduce((a, s) => a + s.totals.sold + s.totals.orders, 0) ?? 0;
  const brought = c?.stalls.reduce((a, s) => a + s.totals.dropped, 0) ?? 0;
  const dropped = c?.stalls.filter((s) => s.dropped).length ?? 0;
  const collected = Object.keys(supply.data?.marks?.collected ?? {}).length;
  const openOf = new Map((supply.data?.stalls ?? []).map((s) => [s.id, s.is_open]));

  return (
    <>
      <StaffPageHeader title="עכשיו" sub={team ? `שישי ${short(team.day)}` : "שישי"} />
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        {closing.error && <Quiet>{closing.error}</Quiet>}
        <div className="grid grid-cols-2 gap-2.5">
          <Go href={FIELD}>
            <Box>
              <Muted>נמכרו ›</Muted>
              <b className="text-2xl font-medium" dir="ltr">
                {c ? `${sold} / ${brought}` : "…"}
              </b>
            </Box>
          </Go>
          <Go href="/staff/money">
            <Box>
              <Muted>נכנס עד עכשיו ›</Muted>
              <b className="text-2xl font-medium">{money.data ? ils(money.data.payments.week.total) : "…"}</b>
            </Box>
          </Go>
        </div>
        {c && (
          <Go href={FIELD}>
          <Box className="flex items-center justify-between gap-2">
            <span>הנהג ›</span>
            <Pill tone={c.stalls.length > 0 && dropped === c.stalls.length ? "ok" : "grey"}>
              {team?.driver ? `${team.driver.name.split(" ")[0]} · ` : ""}
              {collected > 0 ? `אסף ${collected} מתוך ${c.stalls.length}` : `פיזר ${dropped} מתוך ${c.stalls.length}`}
            </Pill>
          </Box>
          </Go>
        )}
        {c && (
          <Go href={FIELD}>
          <Box className="py-1">
            {c.stalls.map((s) => {
              const seller = supply.data?.scheduled[s.stall.id]?.[0]?.name;
              const out = s.lines.filter((l) => l.dropped > 0 && l.dropped + l.transfers_in - l.transfers_out - l.sold - l.orders <= 0).map((l) => l.title);
              const open = openOf.get(s.stall.id);
              const n = s.totals.sold + s.totals.orders;
              const rev = s.cashExpected + (c.digital?.[s.stall.id] ?? 0);
              return (
                <Line key={s.stall.id}>
                  <div>
                    <b className="font-medium">{s.stall.name}</b>
                    {seller && <Muted>{seller.split(" ")[0]}</Muted>}
                  </div>
                  <div className="flex flex-col items-end gap-0.5">
                    {!s.dropped ? <Pill>מחכה לנהג</Pill> : open === false && n > 0 ? <Pill>נסגר</Pill> : <Pill tone="ok">פתוח</Pill>}
                    {out.length > 0 ? (
                      <Warn className="text-[13px]">{out.join(", ")} נגמר</Warn>
                    ) : s.dropped ? (
                      <Muted className="text-[13px]">
                        {n}
                        {rev ? ` · ${ils(rev)}` : ""}
                      </Muted>
                    ) : null}
                  </div>
                </Line>
              );
            })}
          </Box>
          </Go>
        )}
      </div>
    </>
  );
}

/** "שישי בשטח": every stall live (the ops manager's screen). */
const FIELD = "/staff/stalls?as=ops";

/** A home tile that opens its page. */
function Go({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="block rounded-xl transition active:opacity-70">
      {children}
    </Link>
  );
}
