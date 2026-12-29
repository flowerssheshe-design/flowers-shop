"use client";

// How a Friday went (owner, 2026-12-30): profit and sales against the usual,
// what stood out, and one line per subject that opens in place.

import * as React from "react";
import Link from "next/link";
import { Box, Btn, Quiet, ils } from "@/components/staff/ui/kit";
import { Some } from "@/components/staff/ui/Some";
import { FoldRow, Lead, PartLine, shekels } from "@/components/staff/owner/payroll/FlowParts";
import { useStaffJson } from "@/components/staff/owner/shared";
import type { Trend } from "@/lib/staff/owner/week-summary";
import type { SummaryResponse } from "@/lib/staff/owner/week-summary-server";
import { formatPhone } from "@/lib/shop";
import { cn } from "@/lib/utils";
import { supplierOdd, type Odd } from "@/lib/staff/owner/week-now";
import { OddRows, type SupplierWeek } from "./OddRows";
import { TasksRow } from "./TasksRow";

const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

/** "12%+ מהרגיל", against the average of the weeks before. */
export function TrendText({ t }: { t: Trend }) {
  // Many times the usual means there was hardly a usual yet.
  if (t.pct === null || t.dir === "flat" || Math.abs(t.pct) > 300) return null;
  return (
    <div className={cn("text-sm", t.dir === "up" ? "text-success" : "text-attention-ink")}>
      {Math.abs(t.pct)}% {t.dir === "up" ? "יותר" : "פחות"} מהרגיל
    </div>
  );
}

export const summaryUrl = (week: string) => `/api/staff/summary?week=${week}`;

export function WeekRecap({ week, more = [] }: { week: string; /** Unusual things only the running week knows. */ more?: Odd[] }) {
  const { data, error, reload } = useStaffJson<SummaryResponse>(summaryUrl(week));
  const supplier = useStaffJson<SupplierWeek>(`/api/staff/supplier/weeks?week=${week}`).data;
  const [open, setOpen] = React.useState<string | null>(null);
  const row = (key: string) => ({ open: open === key, onToggle: () => setOpen(open === key ? null : key) });

  // Moving to another week, the answer of the last one may still be here.
  if (!data || data.summary.weekStart !== week) {
    return (
      <Quiet>
        {error ?? "טוען…"}
        {error && (
          <Btn tone="outline" small className="mx-auto mt-3" onClick={() => void reload()}>
            לנסות שוב
          </Btn>
        )}
      </Quiet>
    );
  }
  const s = data.summary;
  const m = data.money;
  const news = s.news.filter((n) => n.key !== "quiet" && n.key !== "ahead");
  const odd = [...supplierOdd(supplier?.weekStart === week ? supplier : null), ...more];
  const sold = (s.bouquets ?? []).reduce((n, b) => n + b.website + b.stall, 0);

  return (
    <>
      <div className="flex gap-10 px-1">
        <Lead label="רווח נקי" value={shekels(s.big.net)} tone={s.big.net < 0 ? "text-attention-ink" : undefined}>
          <TrendText t={s.big.netTrend} />
        </Lead>
        <Lead label="מכירות" value={ils(s.big.sales)}>
          <TrendText t={s.big.salesTrend} />
        </Lead>
      </div>

      {news.length + odd.length > 0 && (
        <Box role="region" aria-label="מה בלט" className="py-0.5">
          <OddRows list={odd} row={row} />
          {news.map((n) => (
            <FoldRow key={n.key} title={<span className={cn("font-normal", n.tone === "bad" && "text-attention-ink")}>{n.title}</span>} {...row(`news:${n.key}`)}>
              <p className="text-sm">{n.text}</p>
            </FoldRow>
          ))}
        </Box>
      )}

      <Box className="py-0.5">
        {s.stalls && (
          <FoldRow title="דוכנים" end={s.stalls.length} {...row("stalls")}>
            <Some
              list={s.stalls}
              row={(x) => (
                <div key={x.stall_id} className="flex min-h-12 items-center justify-between gap-3 border-t border-line py-1.5 first:border-t-0">
                  <span className="min-w-0">
                    <span className="block truncate">{x.name}</span>
                    {(x.cashGap !== 0 || x.gap > 0) && (
                      <span className="block text-sm text-attention-ink">
                        {[x.cashGap < 0 ? `חסרים ${ils(-x.cashGap)}` : x.cashGap > 0 ? `עודף ${ils(x.cashGap)}` : null, x.gap > 0 ? `חסרים ${x.gap} זרים` : null].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-end tabular-nums">
                    {ils(x.revenue)}
                    <span className="block text-sm text-muted-foreground">{x.bouquets} זרים</span>
                  </span>
                </div>
              )}
            />
            <More href="/staff/summary/stalls">לכל הנתונים</More>
          </FoldRow>
        )}
        {s.bouquets && (
          <FoldRow title="זרים" end={`${sold} נמכרו`} {...row("bouquets")}>
            <Some
              list={s.bouquets}
              row={(b) => (
                <div key={b.product_id} className="flex min-h-12 items-center justify-between gap-3 border-t border-line py-1.5 first:border-t-0">
                  <span className="min-w-0">
                    <span className="block truncate">{b.title}</span>
                    {b.soldOutAt && <span className="block truncate text-sm text-muted-foreground">נגמר ב-{b.soldOutAt}</span>}
                  </span>
                  <span className="shrink-0 text-end tabular-nums">
                    {b.website + b.stall}
                    <span className="block text-sm text-muted-foreground">רווח {shekels(b.profit)}</span>
                  </span>
                </div>
              )}
            />
            {s.discounts && s.discounts.donated > 0 && <PartLine name="נשארו או נתרמו" amount={String(s.discounts.donated)} />}
            {s.discounts && s.discounts.amount > 0 && <PartLine name="הנחות בדוכנים" amount={ils(s.discounts.amount)} />}
            <More href="/staff/summary/bouquets">לכל הנתונים</More>
          </FoldRow>
        )}
        {data.web.total > 0 && (
          <FoldRow title="הזמנות מהאתר" end={data.web.done === data.web.total ? <Done>{data.web.total} הגיעו</Done> : `${data.web.done} מתוך ${data.web.total} הגיעו`} {...row("orders")}>
            {s.customers && (
              <>
                <PartLine name="לקוחות חדשים" amount={String(s.customers.fresh)} />
                <PartLine name="לקוחות שחזרו" amount={String(s.customers.returning)} />
                {s.customers.gone.length > 0 && <p className="pt-1 text-sm text-muted-foreground">קבועים שלא הזמינו</p>}
                <Some
                  list={s.customers.gone}
                  row={(g) => (
                    <a key={g.phone} href={`tel:${g.phone}`} className="flex min-h-11 items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">{g.name}</span>
                      <bdi dir="ltr" className="shrink-0 tabular-nums">
                        {formatPhone(g.phone)}
                      </bdi>
                    </a>
                  )}
                />
              </>
            )}
            {(s.ahead ?? []).map((a) => (
              <PartLine key={a.friday} name={`הוזמן לשישי ${dm(a.friday)}`} amount={String(a.orders)} />
            ))}
            <More href="/staff/orders">לדף ההזמנות</More>
          </FoldRow>
        )}
        {s.sellers && (
          <FoldRow title="מוכרים" end={s.sellers.length} {...row("sellers")}>
            <Some list={s.sellers} row={(x) => <PartLine key={x.name} name={x.name} amount={ils(x.revenue)} />} />
          </FoldRow>
        )}
        <FoldRow title="כסף" end={shekels(m.net)} {...row("money")}>
          <PartLine name="מכירות" amount={ils(m.sales)} />
          <PartLine name="זרים" amount={shekels(-m.flowers)} />
          <PartLine name="שכר" amount={shekels(-m.pay)} />
          <PartLine name="הוצאות" amount={shekels(-m.expenses)} />
          <More href="/staff/money">לדף הכסף</More>
        </FoldRow>
        <TasksRow week={week} readOnly {...row("tasks")} />
      </Box>
    </>
  );
}

export const Done = ({ children }: { children: React.ReactNode }) => <span className="text-success">{children} ✓</span>;

export function More({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center text-sm underline underline-offset-2">
      {children}
    </Link>
  );
}
