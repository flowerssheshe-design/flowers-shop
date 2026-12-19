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
import { cn } from "@/lib/utils";
import { compareClosings } from "@/lib/staff/owner/closing-compare";
import { fridayTeam, useJson, type PayData } from "@/components/staff/ops2/OpsWeek";
import { SplitTask } from "@/components/staff/ops2/SplitTask";
import { splitDone, type SplitStatusInput } from "@/lib/staff/ops/task-status";

type SupplierLite = { week: { weekStart: string; supplierOrderAt: string }; supplierOrderedAt: string | null; lines: { final_qty: number }[] };
type ClosingLite = {
  stalls: {
    stall: { id: string; name: string };
    dropped: { at: string } | null;
    lines: { product_id: string; title: string; dropped: number; transfers_in: number; transfers_out: number; sold: number; orders: number }[];
    totals: { dropped: number; sold: number; orders: number };
    cashExpected: number;
    /** The ops manager's final closing, once saved. */
    saved?: { cash_counted: number | null; donated: Record<string, number> } | null;
  }[];
  digital?: Record<string, number>;
  /** The seller's "סגרתי דוכן": what is left, the cash in the till, and the change put in at opening. */
  seller?: Record<string, { left: Record<string, number>; cash: number | null; at: string; openingCash: number | null }>;
};
type SupplyLite = { stalls: { id: string; name: string; is_open?: boolean }[]; scheduled: Record<string, { name: string }[]>; marks?: { collected?: Record<string, string> } };
type MoneyLite = {
  payments: { week: { total: number; bit: number; paybox: number; cash: number } };
  current: {
    finance: { revenue: { total: number }; supplierCost: number; supplierCostBasis: "order" | "sold"; payroll: number };
  } | null;
};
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

/**
 * `day`: the weekday the page loaded its data for (so the view matches it).
 * Friday's home is "שישי חי" (owner, 2026-12-10); the other days the week.
 */
export function OwnerNow({ day }: { day?: number }) {
  const today = day ?? weekdayNow();
  return today === 5 ? <FridayNow /> : <MidWeek day={today} />;
}

type SplitView = Omit<SplitStatusInput, "products"> & {
  stalls: { id: string; name: string }[];
  products: { id: string; title: string; live: number; toSplit?: number; plan: Record<string, number>; stallFree?: Record<string, number>; pickups?: Record<string, number> }[];
};

/**
 * What the ops manager split to each stall (owner, 2026-12-20): every stall
 * with its bouquets, tap a stall for the list, "שינוי" opens the split itself.
 */
function SplitBox({ data, onChange }: { data: SplitView; onChange: () => void }) {
  const [open, setOpen] = React.useState<string | null>(null);
  const done = splitDone(data);
  const rows = data.stalls.map((st) => {
    const items = data.products
      .map((p) => ({ title: p.title, free: (data.lockedAt ? p.stallFree ?? p.plan : p.plan)[st.id] ?? 0, orders: p.pickups?.[st.id] ?? 0 }))
      .filter((x) => x.free + x.orders > 0);
    return { st, items, free: items.reduce((n, x) => n + x.free, 0), orders: items.reduce((n, x) => n + x.orders, 0) };
  });
  const left = data.products.reduce((n, p) => n + Math.max(0, (p.toSplit ?? p.live) - Object.values(p.plan).reduce((a, b) => a + (b || 0), 0)), 0);
  const any = rows.some((x) => x.free + x.orders > 0);
  return (
    <Box className="py-1">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <b className="font-medium">חלוקה לדוכנים</b>
          {done ? <Pill tone="ok">בוצע</Pill> : <Muted>עד חמישי</Muted>}
        </span>
        <button type="button" onClick={onChange} className="min-h-11 text-sm underline underline-offset-2">
          {any ? "שינוי" : "לחלק"}
        </button>
      </div>
      {!any ? (
        <Muted className="pb-2.5">מנהל התפעול עוד לא חילק</Muted>
      ) : (
        rows.map(({ st, items, free, orders }) => (
          <div key={st.id} className="border-t border-[#ECE8DE]">
            <button
              type="button"
              onClick={() => setOpen(open === st.id ? null : st.id)}
              aria-expanded={open === st.id}
              className="flex min-h-11 w-full items-center justify-between gap-2 text-start"
            >
              <span className="min-w-0 truncate">{st.name}</span>
              <span className="shrink-0 text-sm tabular-nums">
                {free + orders} זרים
                {orders > 0 && <span className="text-muted-foreground"> · {orders} להזמנות</span>}
              </span>
            </button>
            {open === st.id && (
              <div className="pb-2 text-sm">
                {items.length === 0 ? (
                  <Muted>לא חולק לדוכן הזה</Muted>
                ) : (
                  items.map((x) => (
                    <div key={x.title} className="flex justify-between gap-2 py-0.5 ps-3 text-muted-foreground">
                      <span className="truncate">{x.title}</span>
                      <span className="shrink-0 tabular-nums">
                        {x.free + x.orders}
                        {x.orders > 0 ? ` (${x.orders} להזמנות)` : ""}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        ))
      )}
      {any && left > 0 && <Warn className="mb-2">נשארו {left} זרים שלא חולקו</Warn>}
    </Box>
  );
}

function MidWeek({ day }: { day: number }) {
  const { toast } = useToast();
  const sup = useJson<SupplierLite>("/api/staff/supplier");
  const sched = useJson<ScheduleData>("/api/staff/schedule");
  const pay = useJson<PayData>("/api/staff/schedule/pay");
  const orders = useJson<OrdersLite>("/api/staff/orders");
  // The stall split, as the ops manager does it (owner, 2026-12-20): a tile, opened here.
  const split = useJson<SplitView>("/api/staff/inventory/split");
  const [splitOpen, setSplitOpen] = React.useState(false);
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

  if (splitOpen) {
    return (
      <SplitTask
        initial={split.data ?? undefined}
        onBack={() => {
          setSplitOpen(false);
          void split.reload();
        }}
      />
    );
  }

  return (
    <>
      <StaffPageHeader title="עכשיו" sub={`${DAYS[day]}${friday ? ` · לשישי ${short(friday)}` : ""}`} />
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        <Go href="/staff/summary/stalls">
          <Box className="flex items-center justify-between gap-2 py-2">
            <b className="font-medium">דוכנים</b>
            <span aria-hidden="true" className="text-muted-foreground">←</span>
          </Box>
        </Go>
        {sup.error && <Quiet>{sup.error}</Quiet>}
        {sup.data && (
          <Go href="/staff/supplier">
            <Box className="flex min-h-12 items-center justify-between gap-2 py-2">
              <span className="min-w-0 truncate">
                <b className="font-medium">הזמנה לספק</b>
                <span className="ms-2 text-sm text-muted-foreground">{total} זרים</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                {sup.data.supplierOrderedAt ? <Pill tone="ok">נשלחה ✓</Pill> : <>ננעלת ב{lockLabel(sup.data.week.supplierOrderAt)}</>}
                <span aria-hidden="true">←</span>
              </span>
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
        {split.data && <SplitBox data={split.data} onChange={() => setSplitOpen(true)} />}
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
          <Btn disabled={saving || amount.trim() === ""} onClick={() => void saveBudget()}>
            {saving ? "שומר…" : "שמור"}
          </Btn>
        </div>
      </Sheet>
    </>
  );
}

/** "שישי חי": the stalls live, Friday's home. */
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
  // Profit so far (owner, 2026-12-10): sales minus every bouquet ordered from the supplier and the week's pay.
  const fin = money.data?.current?.finance ?? null;
  const profit = fin ? fin.revenue.total - fin.supplierCost - fin.payroll : 0;
  // One stall open at a time: tap a stall for its full detail, tap again to fold it.
  const [openStall, setOpenStall] = React.useState<string | null>(null);
  const [soldOpen, setSoldOpen] = React.useState(false);

  return (
    <>
      <StaffPageHeader title="שישי חי" sub={team ? `שישי ${short(team.day)}` : "שישי"} />
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        {closing.error && <Quiet>{closing.error}</Quiet>}
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => setSoldOpen((v) => !v)} aria-expanded={soldOpen} className="text-start">
            <Box className={cn(soldOpen && "ring-1 ring-black/20")}>
              <Muted>נמכרו {soldOpen ? "⌃" : "⌄"}</Muted>
              <b className="text-2xl font-medium" dir="ltr">
                {c ? `${sold} / ${brought}` : "…"}
              </b>
            </Box>
          </button>
          <Go href="/staff/money">
            <Box>
              <Muted>נכנס עד עכשיו ›</Muted>
              <b className="text-2xl font-medium">{money.data ? ils(money.data.payments.week.total) : "…"}</b>
            </Box>
          </Go>
        </div>
        {soldOpen && c && <SoldWhere c={c} />}
        {fin && (
          <Go href="/staff/money">
            <Box>
              <div className="flex items-baseline justify-between gap-2">
                <Muted>רווח עד עכשיו ›</Muted>
                <b className={`text-2xl font-medium ${profit < 0 ? "text-[#A32D2D]" : ""}`} dir="ltr">
                  {profit < 0 ? `−${ils(-profit)}` : ils(profit)}
                </b>
              </div>
              <Muted className="mt-1 text-[13px]">
                מכירות {ils(fin.revenue.total)} · זרים {ils(fin.supplierCost)}
                {" "}· שכר {ils(fin.payroll)}
              </Muted>
            </Box>
          </Go>
        )}
        {c && (
          <Box className="flex items-center justify-between gap-2">
            <span>הנהג</span>
            <Pill tone={c.stalls.length > 0 && dropped === c.stalls.length ? "ok" : "grey"}>
              {team?.driver ? `${team.driver.name.split(" ")[0]} · ` : ""}
              {collected > 0 ? `אסף ${collected} מתוך ${c.stalls.length}` : `פיזר ${dropped} מתוך ${c.stalls.length}`}
            </Pill>
          </Box>
        )}
        <Go href="/staff/summary/stalls">
          <Box className="flex items-center justify-between gap-2 py-2">
            <b className="font-medium">דוכנים</b>
            <span aria-hidden="true" className="text-muted-foreground">←</span>
          </Box>
        </Go>
        {c && (
          <Box className="py-1">
            {c.stalls.map((s) => {
              const seller = supply.data?.scheduled[s.stall.id]?.[0]?.name;
              const out = s.lines.filter((l) => l.dropped > 0 && l.dropped + l.transfers_in - l.transfers_out - l.sold - l.orders <= 0).map((l) => l.title);
              const open = openOf.get(s.stall.id);
              const n = s.totals.sold + s.totals.orders;
              const rev = s.cashExpected + (c.digital?.[s.stall.id] ?? 0);
              const isOpen = openStall === s.stall.id;
              return (
                <div key={s.stall.id} className="border-b border-black/5 last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setOpenStall(isOpen ? null : s.stall.id)}
                    aria-expanded={isOpen}
                    className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-start"
                  >
                    <div>
                      <b className="font-medium">{s.stall.name}</b>
                      {seller && <Muted>{seller.split(" ")[0]}</Muted>}
                    </div>
                    <div className="flex items-center gap-2">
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
                      <span aria-hidden="true" className={`text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`}>
                        ⌄
                      </span>
                    </div>
                  </button>
                  {isOpen && <StallDetail s={s} digital={c.digital?.[s.stall.id] ?? 0} closed={c.seller?.[s.stall.id]} />}
                </div>
              );
            })}
          </Box>
        )}
        {c && <ClosingCompare c={c} />}
      </div>
    </>
  );
}

type StallLite = ClosingLite["stalls"][number];

/** Tap "נמכרו" (owner, 2026-12-10): where it sold — at each stall, and website orders picked up there. */
function SoldWhere({ c }: { c: ClosingLite }) {
  const rows = c.stalls.map((s) => ({ id: s.stall.id, name: s.stall.name, at: s.totals.sold, web: s.totals.orders, had: s.totals.dropped }));
  const sum = rows.reduce((a, r) => ({ at: a.at + r.at, web: a.web + r.web, had: a.had + r.had }), { at: 0, web: 0, had: 0 });
  const cell = "px-1 py-1.5 text-center tabular-nums";
  return (
    <Box className="py-1">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1 text-start font-normal" />
            <th className={`${cell} font-normal`}>בדוכן</th>
            <th className={`${cell} font-normal`}>מהאתר</th>
            <th className={`${cell} font-normal`}>סה״כ</th>
            <th className={`${cell} font-normal`}>מתוך</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-black/5">
              <td className="py-1.5">{r.name}</td>
              <td className={cell}>{r.at}</td>
              <td className={cell}>{r.web}</td>
              <td className={cn(cell, "font-medium")}>{r.at + r.web}</td>
              <td className={cn(cell, "text-muted-foreground")}>{r.had}</td>
            </tr>
          ))}
          <tr className="border-t border-black/10 font-medium">
            <td className="py-1.5">סה״כ</td>
            <td className={cell}>{sum.at}</td>
            <td className={cell}>{sum.web}</td>
            <td className={cell}>{sum.at + sum.web}</td>
            <td className={cn(cell, "text-muted-foreground")}>{sum.had}</td>
          </tr>
        </tbody>
      </table>
    </Box>
  );
}

const shekels = (n: number) => (n < 0 ? `−${ils(-n)}` : ils(n));

/**
 * After closing (owner, 2026-12-10): one quiet row per stall, ✓ or its gap; tap a gap for
 * what it should be, what was counted, and whether the ops manager fixed the seller.
 */
function ClosingCompare({ c }: { c: ClosingLite }) {
  const rows = compareClosings(c.stalls, c.seller ?? {});
  const [open, setOpen] = React.useState<string | null>(null);
  if (rows.length === 0)
    return (
      <Box className="flex items-baseline justify-between gap-2 py-2">
        <b className="font-medium">סגירה</b>
        <Muted className="text-[13px]">עוד אף דוכן לא נסגר</Muted>
      </Box>
    );
  // Final numbers first (owner, 2026-12-10): the ops manager's closing, else the seller's.
  // Laid out like the "דוכנים" page: tiles, then a row and a bar per stall, tap for the detail.
  type Row = (typeof rows)[number];
  const cashOf = (r: Row) => r.cash.final ?? r.cash.seller ?? 0;
  const leftOf = (r: Row) => r.left.final ?? r.left.seller ?? 0;
  const list = [...rows].sort((a, b) => cashOf(b) - cashOf(a));
  const max = Math.max(1, ...list.map(cashOf));
  const totalCash = rows.reduce((n, r) => n + cashOf(r), 0);
  const totalLeft = rows.reduce((n, r) => n + leftOf(r), 0);
  const cashGap = rows.reduce((n, r) => n + (r.cashGap ?? 0), 0);
  const leftGap = rows.reduce((n, r) => n + (r.leftGap ?? 0), 0);
  const notClosed = c.stalls.length - rows.length;
  const bad = Boolean(cashGap || leftGap);
  return (
    <>
      <div className="flex items-baseline justify-between gap-2 px-1 pt-2">
        <b className="font-medium">סגירה</b>
        {notClosed > 0 && <Muted className="text-[13px]">עוד {notClosed} לא נסגרו</Muted>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Box className="px-2.5">
          <Muted className="text-xs">מזומן סופי</Muted>
          <b className="text-lg font-medium">{shekels(totalCash)}</b>
        </Box>
        <Box className="px-2.5">
          <Muted className="text-xs">זרים נשארו</Muted>
          <b className="text-lg font-medium">{totalLeft}</b>
        </Box>
        <Box className="px-2.5">
          <Muted className="text-xs">פער</Muted>
          <b className={cn("text-lg font-medium", bad ? "text-[#A32D2D]" : "text-[#3B6D11]")}>{!bad ? "✓" : cashGap ? shekels(cashGap) : `${leftGap > 0 ? "−" : "+"}${Math.abs(leftGap)} זרים`}</b>
        </Box>
      </div>
      <Box className="py-1">
        {list.map((r, i) => {
          const isOpen = open === r.stall_id;
          const off = Boolean(r.cashGap || r.leftGap);
          const width = Math.max(4, Math.round((cashOf(r) / max) * 100));
          // Two columns (owner, 2026-12-10): money on one side, bouquets left on the other, the gap last.
          const money = (v: number | null) => (v === null ? "—" : shekels(v));
          const count = (v: number | null) => (v === null ? "—" : String(v));
          const facts: [string, string, boolean?][] = [
            ["מזומן לפי המכירות", money(r.cash.list)],
            ["זרים שנשארו לפי המכירות", count(r.left.list)],
            ["המוכר ספר", money(r.cash.seller)],
            ["זרים שנשארו לפי המוכר", count(r.left.seller)],
            ["המנהל ספר", money(r.cash.final)],
            ["זרים שנשארו לפי המנהל", count(r.left.final)],
            ["פער מזומן", r.cashGap ? shekels(r.cashGap) : "✓", Boolean(r.cashGap)],
            ["פער זרים", r.leftGap ? (r.leftGap > 0 ? `חסרים ${r.leftGap}` : `${-r.leftGap} עודף`) : "✓", Boolean(r.leftGap)],
          ];
          return (
            <div key={r.stall_id} className="border-b border-black/5 last:border-b-0">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : r.stall_id)}
                aria-expanded={isOpen}
                className="flex w-full flex-col gap-1.5 py-2.5 text-start"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="font-medium">
                    {i === 0 && list.length > 1 ? "🏆 " : ""}
                    {r.name}
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    <b className="font-medium">{shekels(cashOf(r))}</b>
                    <span aria-hidden="true" className={cn("text-muted-foreground transition-transform", isOpen && "rotate-180")}>
                      ⌄
                    </span>
                  </span>
                </span>
                <span className="h-1.5 w-full rounded-full bg-black/5">
                  <span className={cn("block h-1.5 rounded-full", off ? "bg-[#E24B4A]" : "bg-[#1D9E75]")} style={{ width: `${width}%` }} />
                </span>
              </button>
              {isOpen && (
                <div className="grid grid-cols-2 gap-x-4 pb-3 text-sm">
                  {facts.map(([k, v, warn]) => (
                    <div key={k} className="flex justify-between gap-2 border-t border-black/5 py-1.5">
                      <span className="text-muted-foreground">{k}</span>
                      <b className={cn("font-medium", warn ? "text-[#A32D2D]" : v === "✓" && "text-[#3B6D11]")}>{v}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </Box>
    </>
  );
}

/**
 * One stall opened (owner, 2026-12-10): per bouquet what it had, sold, website
 * orders and left; then the money: cash, Bit / PayBox, and the seller's count.
 */
function StallDetail({ s, digital, closed }: { s: StallLite; digital: number; closed?: NonNullable<ClosingLite["seller"]>[string] }) {
  const rows = s.lines.map((l) => {
    const had = l.dropped + l.transfers_in - l.transfers_out;
    const left = closed ? closed.left[l.product_id] ?? 0 : Math.max(0, had - l.sold - l.orders);
    return { ...l, had, left };
  });
  const sum = rows.reduce((a, r) => ({ had: a.had + r.had, sold: a.sold + r.sold, orders: a.orders + r.orders, left: a.left + r.left }), { had: 0, sold: 0, orders: 0, left: 0 });
  const countedCash = closed?.cash != null ? closed.cash - (closed.openingCash ?? 0) : null;
  const cell = "px-1 py-1.5 text-center tabular-nums";
  return (
    <div className="pb-3 text-sm">
      {rows.length === 0 ? (
        <Muted className="py-2">עוד לא הורדו זרים</Muted>
      ) : (
        <table className="w-full">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 text-start font-normal">זר</th>
              <th className={`${cell} font-normal`}>היה</th>
              <th className={`${cell} font-normal`}>נמכר</th>
              <th className={`${cell} font-normal`}>הזמנות</th>
              <th className={`${cell} font-normal`}>{closed ? "נשאר" : "אמור להישאר"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id} className="border-t border-black/5">
                <td className="py-1.5">
                  {r.title}
                  {(r.transfers_in > 0 || r.transfers_out > 0) && (
                    <span className="text-xs text-muted-foreground">
                      {r.transfers_in > 0 ? ` · +${r.transfers_in} הועברו אליו` : ""}
                      {r.transfers_out > 0 ? ` · −${r.transfers_out} הועברו ממנו` : ""}
                    </span>
                  )}
                </td>
                <td className={cell}>{r.had}</td>
                <td className={cell}>{r.sold}</td>
                <td className={cell}>{r.orders}</td>
                <td className={cell}>{r.left}</td>
              </tr>
            ))}
            <tr className="border-t border-black/10 font-medium">
              <td className="py-1.5">סה״כ</td>
              <td className={cell}>{sum.had}</td>
              <td className={cell}>{sum.sold}</td>
              <td className={cell}>{sum.orders}</td>
              <td className={cell}>{sum.left}</td>
            </tr>
          </tbody>
        </table>
      )}
      <div className="mt-2 flex flex-col gap-0.5 rounded-lg bg-black/[0.03] px-2.5 py-2">
        <div className="flex justify-between"><span>מזומן (לפי המכירות)</span><b className="font-medium">{ils(s.cashExpected)}</b></div>
        <div className="flex justify-between"><span>ביט / פייבוקס</span><b className="font-medium">{ils(digital)}</b></div>
        <div className="flex justify-between border-t border-black/5 pt-1"><span>סה״כ</span><b className="font-medium">{ils(s.cashExpected + digital)}</b></div>
        {closed && (
          <>
            {closed.openingCash != null && (
              <div className="flex justify-between text-muted-foreground"><span>עודף בפתיחה</span><span>{ils(closed.openingCash)}</span></div>
            )}
            <div className="flex justify-between">
              <span>המוכר ספר בסגירה</span>
              <b className="font-medium">{countedCash === null ? "—" : ils(countedCash)}</b>
            </div>
            {countedCash !== null && countedCash !== s.cashExpected && (
              <Warn className="text-[13px]">
                {countedCash < s.cashExpected ? `חסר ${ils(s.cashExpected - countedCash)} במזומן` : `עודף ${ils(countedCash - s.cashExpected)} במזומן`}
              </Warn>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** A home tile that opens its page. */
function Go({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="block rounded-xl transition active:opacity-70">
      {children}
    </Link>
  );
}
