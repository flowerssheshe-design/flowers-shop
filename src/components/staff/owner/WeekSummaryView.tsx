"use client";

// The owner's weekly summary (docs/stock-plan.md §5.7): the news first, then
// three big numbers, then folded sections that only show when they have
// something this week, and "אישור השבוע" at the end.

import * as React from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { cn, formatILS } from "@/lib/utils";
import { addDays } from "@/lib/staff/week";
import type { NewsCard, Trend } from "@/lib/staff/owner/week-summary";
import type { SummaryResponse } from "@/lib/staff/owner/week-summary-server";
import { ErrorState, LoadingState, sendJson, useStaffJson } from "./shared";

/** "12.12" */
const dm = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
};

const TONE: Record<NewsCard["tone"], string> = {
  good: "border-emerald-200 bg-emerald-50",
  bad: "border-rose-200 bg-rose-50",
  info: "border-sky-200 bg-sky-50",
};

function TrendTag({ t }: { t: Trend }) {
  if (t.pct === null) return null;
  const Icon = t.dir === "up" ? ArrowUpRight : t.dir === "down" ? ArrowDownRight : ArrowRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium",
        t.dir === "up" ? "text-emerald-700" : t.dir === "down" ? "text-rose-700" : "text-muted-foreground",
      )}
      title="מול ממוצע השבועות הקודמים"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {t.pct > 0 ? "+" : ""}
      {t.pct}%
    </span>
  );
}

function Big({ label, value, trend, bad }: { label: string; value: string; trend?: Trend; bad?: boolean }) {
  return (
    <div className="rounded-lg border bg-background p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-bold tabular-nums", bad && "text-rose-700")}>{value}</p>
      {trend && <TrendTag t={trend} />}
    </div>
  );
}

function Fold({ title, count, children }: { title: string; count?: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border bg-background">
      <summary className="flex cursor-pointer list-none items-center justify-between p-3 font-medium">
        <span>
          {title}
          {count && <span className="ms-2 text-xs font-normal text-muted-foreground">{count}</span>}
        </span>
        <ChevronLeft className="h-4 w-4 text-muted-foreground transition group-open:-rotate-90" aria-hidden="true" />
      </summary>
      <div className="overflow-x-auto border-t p-3 text-sm">{children}</div>
    </details>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-right text-xs text-muted-foreground">
        <tr>
          {head.map((h) => (
            <th key={h} className="pb-2 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-t">
            {r.map((c, j) => (
              <td key={j} className="py-1.5 tabular-nums">
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function WeekSummaryView() {
  const [week, setWeek] = React.useState<string | null>(null);
  const { data, error, loading, reload, setData } = useStaffJson<SummaryResponse>(`/api/staff/summary${week ? `?week=${week}` : ""}`);
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  const s = data.summary;
  const isLatest = s.weekStart >= data.latestWeek;

  async function approve() {
    setBusy(true);
    try {
      const r = await sendJson<{ approvedAt: string }>("/api/staff/summary", "POST", { weekStart: s.weekStart });
      setData((d) => (d ? { ...d, approvedAt: r.approvedAt, approvedBy: null } : d));
      toast({ title: "השבוע אושר", variant: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "האישור נכשל", variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("space-y-4", loading && "opacity-60")}>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => setWeek(addDays(s.weekStart, -7))}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          שבוע קודם
        </Button>
        <p className="font-medium">שישי {dm(s.friday)}</p>
        <Button variant="ghost" size="sm" disabled={isLatest} onClick={() => setWeek(addDays(s.weekStart, 7))}>
          שבוע הבא
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <section aria-label="השבוע בקצרה" className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">השבוע בקצרה</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {s.news.map((n) => (
            <div key={n.key} className={cn("rounded-lg border p-3", TONE[n.tone])}>
              <p className="font-semibold">{n.title}</p>
              <p className="text-sm text-muted-foreground">{n.text}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-3 gap-2">
        <Big label="מכירות" value={formatILS(s.big.sales)} trend={s.big.salesTrend} />
        <Big label="רווח נקי" value={formatILS(s.big.net)} trend={s.big.netTrend} bad={s.big.net < 0} />
        <Big label="פער בדוכנים" value={`${s.big.gap} זרים`} bad={s.big.gap > 0} />
      </div>

      <div className="space-y-2">
        {s.bouquets && (
          <Fold title="זרים" count={`${s.bouquets.length} סוגים`}>
            <Table
              head={["זר", "אתר", "דוכן", "הכנסה", "רווח", "נגמר ב"]}
              rows={s.bouquets.map((b) => [b.title, b.website, b.stall, formatILS(b.revenue), formatILS(b.profit), b.soldOutAt ?? "—"])}
            />
          </Fold>
        )}
        {s.stalls && (
          <Fold title="דוכנים" count={`${s.stalls.length}`}>
            <Table
              head={["דוכן", "מכירות", "זרים", "לשעת עבודה", "שעת שיא", "פער"]}
              rows={s.stalls.map((st) => [
                st.name,
                formatILS(st.revenue),
                st.bouquets,
                st.perHour === null ? "—" : formatILS(st.perHour),
                st.peakHour ?? "—",
                st.gap > 0 ? `${st.gap}${st.gapNote ? ` (${st.gapNote})` : ""}` : "—",
              ])}
            />
          </Fold>
        )}
        {s.discounts && (
          <Fold title="הנחות ותרומה">
            <ul className="space-y-1">
              {s.discounts.amount > 0 && <li>ירד על הנחות בדוכנים: {formatILS(s.discounts.amount)}</li>}
              {s.discounts.donated > 0 && <li>זרים שהלכו לתרומה: {s.discounts.donated}</li>}
            </ul>
          </Fold>
        )}
        {s.customers && (
          <Fold title="לקוחות" count={s.customers.gone.length ? `${s.customers.gone.length} נעלמו` : undefined}>
            <ul className="space-y-1">
              <li>חזרו שוב: {s.customers.returning}</li>
              <li>חדשים: {s.customers.fresh}</li>
              {s.customers.gone.length > 0 && (
                <li>
                  קבועים שלא הזמינו השבוע:{" "}
                  {s.customers.gone.map((g, i) => (
                    <span key={g.phone}>
                      {i > 0 && ", "}
                      {g.name} <span dir="ltr">{g.phone}</span>
                    </span>
                  ))}
                </li>
              )}
            </ul>
          </Fold>
        )}
        {s.supplier && (
          <Fold title="ספק: הוזמן מול הגיע">
            <Table head={["זר", "הוזמן", "הגיע"]} rows={s.supplier.map((l) => [l.title, l.ordered, l.arrived === l.ordered ? l.arrived : `${l.arrived} (${l.arrived - l.ordered > 0 ? "+" : ""}${l.arrived - l.ordered})`])} />
          </Fold>
        )}
        {s.ahead && (
          <Fold title="הזמנות קדימה" count={`${s.ahead.reduce((n, a) => n + a.orders, 0)}`}>
            <Table head={["שישי", "הזמנות", "זרים"]} rows={s.ahead.map((a) => [dm(a.friday), a.orders, a.bouquets])} />
          </Fold>
        )}
        {s.sellers && (
          <Fold title="מכירות לפי מוכר">
            <Table head={["מוכר", "מכירות", "סכום"]} rows={s.sellers.map((x) => [x.name, x.sales, formatILS(x.revenue)])} />
          </Fold>
        )}
      </div>

      <div className="rounded-lg border bg-background p-3">
        {data.approvedAt ? (
          <p className="flex items-center gap-2 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            השבוע אושר{data.approvedBy ? ` על ידי ${data.approvedBy}` : ""}.
          </p>
        ) : (
          <Button className="w-full" onClick={() => void approve()} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            אישור השבוע
          </Button>
        )}
      </div>
    </div>
  );
}
