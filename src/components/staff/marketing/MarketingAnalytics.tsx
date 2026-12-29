"use client";

// "נתוני שיווק": orders first, then through whom they came, then the visits
// week by week. A row opens for the rest (owner, 2026-12-28: minimal, nothing missing).

import * as React from "react";
import Link from "next/link";
import { Link2, UserRound } from "lucide-react";
import { useStaffRefresh } from "@/lib/staff/refresh";
import type { AnalyticsResult, SourcePoint } from "@/lib/staff/marketing/analytics";
import { FoldRow, Head, Lead, PartLine, SOFT_FIELD, Swatch, shekels } from "@/components/staff/owner/payroll/FlowParts";
import { Segmented } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { ErrorState, Loading, api } from "./ui";

type Period = "week" | "4weeks" | "custom";
const PERIODS: { key: Period; label: string }[] = [
  { key: "week", label: "השבוע" },
  { key: "4weeks", label: "4 שבועות" },
  { key: "custom", label: "תאריכים" },
];
/** Rows shown before "עוד". */
const FEW = 6;

const SURFACE = "rounded-xl bg-card px-3.5";
const day = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
const orders = (n: number) => count(n, "הזמנה אחת", "הזמנות");
const visits = (n: number) => count(n, "כניסה אחת", "כניסות");
const signups = (n: number) => count(n, "נרשם אחד", "נרשמו");
const rate = (o: number, v: number) => (v > 0 && o <= v ? `${Math.round((o / v) * 1000) / 10}%` : "—");

export function MarketingAnalytics() {
  const [period, setPeriod] = React.useState<Period>("4weeks");
  const [range, setRange] = React.useState({ from: "", to: "" });
  const [data, setData] = React.useState<AnalyticsResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [open, setOpen] = React.useState<string | null>(null);
  const [all, setAll] = React.useState(false);
  const asked = React.useRef(0);

  const { from, to } = range;
  const ready = period !== "custom" || (from !== "" && to !== "" && from <= to);
  const load = React.useCallback(async () => {
    if (!ready) return;
    const mine = ++asked.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams(period === "custom" ? { period, from, to } : { period });
      const next = await api<AnalyticsResult>(`/api/staff/marketing/analytics?${qs}`);
      // A slower answer of an earlier choice never replaces the newer one.
      if (mine === asked.current) setData(next);
    } catch (e) {
      if (mine === asked.current) setError((e as Error).message);
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, [ready, period, from, to]);

  React.useEffect(() => void load(), [load]);
  useStaffRefresh(load);

  const toggle = (key: string) => setOpen((o) => (o === key ? null : key));

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Segmented value={period} onChange={setPeriod} options={PERIODS} label="תקופה" />
        {period === "custom" && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="date" aria-label="מתאריך" className={cn(SOFT_FIELD, "flex-1")} value={from} max={to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
            עד
            <input type="date" aria-label="עד תאריך" className={cn(SOFT_FIELD, "flex-1")} value={to} min={from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
          </div>
        )}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <Lead label={`הזמנות באתר, ${day(data.from)} עד ${day(data.to)}`} value={String(data.totals.orders)}>
            <p className="text-[15px] tabular-nums">
              <bdi>{shekels(data.totals.amount)}</bdi>
              <span className="text-muted-foreground">
                {" "}
                · {visits(data.totals.visits)} · {rate(data.totals.orders, data.totals.visits)} הזמינו
              </span>
            </p>
          </Lead>

          <Sources rows={data.sources} open={open} toggle={toggle} all={all} showAll={() => setAll(true)} />
          {data.weeks.length > 1 && <Weeks data={data} open={open} toggle={toggle} />}
          <More data={data} open={open} toggle={toggle} />
        </div>
      )}
    </div>
  );
}

type FoldProps = { open: string | null; toggle: (key: string) => void };

/** Through whom the orders came: workers and campaign links, the rest at the end. */
function Sources({ rows, open, toggle, all, showAll }: FoldProps & { rows: SourcePoint[]; all: boolean; showAll: () => void }) {
  const links = rows.filter((r) => r.linkId);
  const direct = rows.find((r) => !r.linkId);
  const shown = all ? links : links.slice(0, FEW);
  return (
    <section className="space-y-1.5">
      <Head
        end={
          <Link href="/staff/marketing/links" className="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline">
            לכל הקישורים
          </Link>
        }
      >
        דרך מי הגיעו
      </Head>
      <div className={SURFACE}>
        {links.length === 0 && <p className="py-4 text-sm text-muted-foreground">עוד לא נכנסו או הזמינו דרך קישור בתקופה הזו.</p>}
        {shown.map((s) => (
          <SourceRow key={s.linkId} s={s} open={open} toggle={toggle} />
        ))}
        {links.length > shown.length && (
          <button type="button" onClick={showAll} className="min-h-11 w-full border-t border-line text-start text-sm text-primary">
            עוד {links.length - shown.length}
          </button>
        )}
        {direct && <SourceRow s={direct} open={open} toggle={toggle} />}
      </div>
    </section>
  );
}

function SourceRow({ s, open, toggle }: FoldProps & { s: SourcePoint }) {
  const key = `s:${s.linkId ?? "direct"}`;
  const Icon = s.worker ? UserRound : Link2;
  return (
    <FoldRow
      title={
        <span className={cn("flex items-center gap-2", !s.linkId && "text-muted-foreground")}>
          {s.linkId && <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={s.worker ? "עובד" : "קישור פרסום"} />}
          <span className="min-w-0 truncate">{s.name}</span>
        </span>
      }
      end={orders(s.orders)}
      endSub={visits(s.visits)}
      open={open === key}
      onToggle={() => toggle(key)}
    >
      <PartLine name="סכום ההזמנות" amount={shekels(s.amount)} />
      <PartLine name="הזמינו מתוך מי שנכנס" amount={rate(s.orders, s.visits)} />
      <PartLine name="נרשמו לאתר" amount={String(s.signups)} />
    </FoldRow>
  );
}

/** Visits as columns, the orders of each week under them. A tap shows the week. */
function Weeks({ data, open, toggle }: FoldProps & { data: AnalyticsResult }) {
  const max = Math.max(1, ...data.weeks.map((w) => w.visits));
  const picked = data.weeks.find((w) => open === `w:${w.weekStart}`);
  return (
    <section className="space-y-1.5">
      <Head
        end={
          <span className="inline-flex items-center gap-1.5">
            <Swatch color="hsl(var(--primary))" /> כניסות
          </span>
        }
      >
        שבוע אחר שבוע
      </Head>
      <div className={cn(SURFACE, "py-3")}>
        <div className="flex gap-1 overflow-x-auto">
          {data.weeks.map((w) => {
            const on = picked === w;
            return (
              <button
                key={w.weekStart}
                type="button"
                aria-expanded={on}
                aria-label={`שבוע ${day(w.weekStart)}: ${visits(w.visits)}, ${orders(w.orders)}`}
                onClick={() => toggle(`w:${w.weekStart}`)}
                className={cn("flex min-w-[52px] flex-1 flex-col items-center rounded-lg px-1 pb-1.5 pt-1 text-[13px] leading-[18px] tabular-nums", on && "bg-line")}
              >
                <span className="flex h-24 w-full flex-col items-center justify-end gap-1">
                  {w.visits}
                  <span className={cn("w-7 rounded-t-[4px] bg-primary", !on && picked && "opacity-50")} style={{ height: `${Math.max(2, Math.round((w.visits / max) * 68))}px` }} />
                </span>
                <span className="mt-1.5 text-muted-foreground">{day(w.weekStart)}</span>
                <span className="whitespace-nowrap font-medium">{w.orders === 1 ? "הזמנה" : `${w.orders} הזמנות`}</span>
              </button>
            );
          })}
        </div>
        {picked && (
          <p className="mt-2 border-t border-line pt-2.5 text-sm" role="status">
            שבוע {day(picked.weekStart)}: {orders(picked.orders)} ב-<bdi>{shekels(picked.amount)}</bdi> · {rate(picked.orders, picked.visits)} הזמינו · {signups(picked.newUsers)}
          </p>
        )}
      </div>
    </section>
  );
}

function More({ data, open, toggle }: FoldProps & { data: AnalyticsResult }) {
  const { customers, topProducts, totals } = data;
  return (
    <section className={SURFACE}>
      <FoldRow
        title="לקוחות"
        end={customers.returning === 1 ? "אחד חזר" : `${customers.returning} חזרו`}
        endSub={customers.new === 1 ? "חדש אחד" : `${customers.new} חדשים`}
        open={open === "customers"}
        onToggle={() => toggle("customers")}
      >
        <PartLine name="הזמנה ראשונה" amount={String(customers.new)} />
        <PartLine name="הזמנות של לקוחות חוזרים" amount={String(customers.returning)} />
        <PartLine name="נרשמו לאתר" amount={String(totals.newUsers)} />
      </FoldRow>
      {topProducts.length > 0 && (
        <FoldRow
          title="הזר הכי מוזמן"
          sub={<span className="truncate">{topProducts[0].title}</span>}
          end={topProducts[0].qty}
          open={open === "products"}
          onToggle={() => toggle("products")}
        >
          {topProducts.map((p) => (
            <PartLine key={p.title} name={p.title} amount={String(p.qty)} />
          ))}
        </FoldRow>
      )}
    </section>
  );
}
