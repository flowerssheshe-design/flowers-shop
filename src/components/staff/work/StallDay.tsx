"use client";

// The seller's day around the selling (owner, 2026-12-28): opening with the
// change in the till and the time, the website orders to put aside, the closing
// time, and closing with what is left and the cash. Nobody asks the seller to
// confirm what arrived.

import { useEffect, useMemo, useState } from "react";
import { Phone } from "lucide-react";
import { useFolderCall } from "@/components/staff/StaffShell";
import { Box, Btn, Muted, Stepper, ils } from "@/components/staff/ui/kit";
import { CheckMark, OpenRow, notesLine } from "@/components/staff/ui/OpenRow";
import { Some } from "@/components/staff/ui/Some";
import { MoneyField, plainField } from "@/components/staff/ui/autosave";
import { cn } from "@/lib/utils";
import { telHref } from "@/lib/staff/shell";
import { formatTime } from "@/lib/staff/work/client";
import { clockOf, countdownText } from "@/lib/staff/work/friday";
import { useNow } from "@/lib/staff/work/use-now";
import type { PickupOrder, StallCount, StallData, StallProduct, StallSale } from "./stall-types";

/** Kept on this phone, so nothing typed is lost when the screen closes. */
export function useKept<T>(key: string, empty: T): [T, (v: T) => void, () => void] {
  const read = () => {
    try {
      const v = JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null;
      return v ?? empty;
    } catch {
      return empty;
    }
  };
  const [at, setAt] = useState<{ key: string; v: T }>(() => ({ key, v: read() }));
  // Another stall was chosen: its own notes.
  const v = at.key === key ? at.v : read();
  useEffect(() => {
    if (at.key !== key) setAt({ key, v: read() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = (next: T) => {
    setAt({ key, v: next });
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* it is still on the screen */
    }
  };
  const clear = () => {
    setAt({ key, v: empty });
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  };
  return [v, set, clear];
}

/** "נפתח ב-" / "נסגר ב-": the time now, until another one is typed. */
function TimeRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex min-h-[60px] items-center justify-between gap-2">
      <span>{label}</span>
      <input
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-[6.5rem] rounded-lg border border-input bg-white px-2 text-center text-lg tabular-nums outline-none focus:border-primary"
      />
    </label>
  );
}

/** The first screen on Friday: the change in the till (filled in), the time, one tap. */
export function OpenStall({ data, friday, busy, onPreview, onOpen }: { data: StallData; friday: boolean; busy: boolean; onPreview: () => void; onOpen: (cash: number | null, at: string) => void }) {
  const now = useNow();
  const [cash, setCash] = useState<number | null | undefined>(undefined);
  const [at, setAt] = useState<string | null>(null);
  const money = cash === undefined ? (data.cash_float ?? null) : cash;
  return (
    <div className="flex min-h-[55vh] flex-col gap-3">
      <Box className="py-0">
        <div className="flex min-h-[60px] items-center justify-between gap-2 border-b border-line">
          <span>עודף בקופה</span>
          <MoneyField label="עודף בקופה" placeholder="0" field={plainField(money, setCash)} />
        </div>
        <TimeRow label="נפתח ב-" value={at ?? clockOf(now)} onChange={(v) => setAt(v || null)} />
      </Box>
      {data.closes_at && <Muted className="px-1">היום סוגרים ב-{data.closes_at}</Muted>}
      <div className="flex-1" />
      {friday ? (
        <Btn className="min-h-14 text-lg" disabled={busy} onClick={() => onOpen(money, at ?? clockOf(new Date()))}>
          {busy ? "פותח…" : "פתחתי דוכן"}
        </Btn>
      ) : (
        <>
          <Btn disabled>פותחים את הדוכן בשישי</Btn>
          <button type="button" onClick={onPreview} className="min-h-11 text-sm underline underline-offset-2">
            לראות את מסך המכירה (תצוגה)
          </button>
        </>
      )}
    </div>
  );
}

const itemsText = (items: { title: string; qty: number }[] | null | undefined) => (items ?? []).map((it) => (it.qty > 1 ? `${it.qty} ${it.title}` : it.title)).join(", ");

/**
 * "לשים בצד קודם": the website orders of this stall, before the selling. Each
 * order gets a ✓ on this phone; an order that comes later joins the list. It
 * only reminds: it never stops a sale.
 */
export function SetAside({ stallId, today, orders }: { stallId: string; today: string; orders: (PickupOrder & { delivery: boolean })[] }) {
  const [done, setDone] = useKept<string[]>(`staff.stall.aside.${stallId}.${today}`, []);
  const waiting = orders.filter((o) => !done.includes(o.id));
  const [picked, setPicked] = useState<boolean | null>(null);
  if (orders.length === 0) return null;
  const open = picked ?? waiting.length > 0;
  const total = new Map<string, number>();
  for (const o of waiting) for (const it of o.items ?? []) total.set(it.title, (total.get(it.title) ?? 0) + it.qty);
  const count = Array.from(total.values()).reduce((a, b) => a + b, 0);
  return (
    <Box className="py-0 pe-1.5">
      <OpenRow
        title={waiting.length > 0 ? <b className="font-medium">לשים בצד קודם</b> : <span className="text-success">ההזמנות בצד ✓</span>}
        sub={
          waiting.length > 0
            ? Array.from(total.entries())
                .map(([t, n]) => `${n} ${t}`)
                .join(", ")
            : undefined
        }
        end={waiting.length > 0 ? (count === 1 ? "זר אחד" : `${count} זרים`) : undefined}
        open={open}
        onToggle={() => setPicked(!open)}
      >
        <Some
          list={[...waiting, ...orders.filter((o) => done.includes(o.id))]}
          row={(o) => {
            const on = done.includes(o.id);
            return (
              <div key={o.id} className="flex min-h-12 items-center justify-between gap-2 border-t border-line">
                <span className={cn("min-w-0", on && "text-muted-foreground")}>
                  <span className="block truncate">{o.customer_name}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {itemsText(o.items)}
                    {o.delivery && " · משלוח"}
                  </span>
                  {!on && notesLine(o) && <span className="line-clamp-2 text-sm">{notesLine(o)}</span>}
                </span>
                <CheckMark
                  word="בצד"
                  on={on}
                  label={on ? `${o.customer_name}: בצד. לבטל` : `שמתי בצד: ${o.customer_name}`}
                  onClick={() => {
                    const next = on ? done.filter((id) => id !== o.id) : [...done, o.id];
                    setDone(next);
                    // The last one: the list folds by itself.
                    if (orders.every((x) => next.includes(x.id))) setPicked(null);
                  }}
                />
              </div>
            );
          }}
        />
      </OpenRow>
    </Box>
  );
}

/** From a quarter of an hour before closing: a calm line with the way to close. */
export function ClosingSoon({ minutes, onClose }: { minutes: number | null; onClose: () => void }) {
  if (minutes === null || minutes > 15) return null;
  return (
    <div role="status" className="flex min-h-14 items-center justify-between gap-2 rounded-xl bg-warning-soft px-3.5 text-warning-ink">
      <b className="font-medium">{countdownText(minutes)}</b>
      <Btn small onClick={onClose}>
        לסגירת הדוכן
      </Btn>
    </div>
  );
}

type CloseDraft = { left?: Record<string, number>; cash?: number | null; at?: string };

/**
 * End of the day: what is left (filled in by the sales) and the cash in the
 * till, about right is fine. What is typed stays on the phone until "סגרתי".
 * What happens to the leftovers is not the seller's call.
 */
export function CloseStall({
  stallId,
  today,
  products,
  dropped,
  sales,
  saved,
  waitingOrders,
  friday,
  busy,
  onClose,
}: {
  stallId: string;
  today: string;
  products: StallProduct[];
  dropped: Record<string, number> | null;
  sales: StallSale[];
  /** Closed already: this is a fix of these numbers. */
  saved: StallCount | null;
  waitingOrders: number;
  friday: boolean;
  busy: boolean;
  onClose: (counts: Record<string, number>, cash: number | null, at: string) => Promise<boolean>;
}) {
  const now = useNow();
  const [draft, setDraft, clear] = useKept<CloseDraft>(`staff.stall.close.${stallId}.${today}`, {});
  const [more, setMore] = useState(true);
  const list = useMemo(() => {
    const sold = new Set(sales.flatMap((s) => (s.items ?? []).map((it) => it.productId)));
    return products.filter((p) => (dropped?.[p.id] ?? 0) > 0 || p.initial_stock > 0 || p.stock > 0 || sold.has(p.id));
  }, [products, dropped, sales]);
  const leftOf = (p: StallProduct) => draft.left?.[p.id] ?? saved?.counts[p.id] ?? Math.max(0, p.stock);
  const total = list.reduce((n, p) => n + leftOf(p), 0);
  const cash = draft.cash !== undefined ? draft.cash : (saved?.cash_counted ?? null);
  const at = draft.at ?? (saved ? formatTime(saved.created_at) : clockOf(now));
  return (
    <div className="flex min-h-[55vh] flex-col gap-3">
      <Box className="py-0">
        <OpenRow title="זרים שנשארו" sub="בערך, לפי המכירות" end={<b className="text-2xl font-medium text-foreground">{total}</b>} open={more} onToggle={() => setMore(!more)}>
          {list.length === 0 && <Muted>אין זרים בדוכן</Muted>}
          {list.map((p) => (
            <div key={p.id} className="flex min-h-[52px] items-center justify-between gap-2">
              <span className="min-w-0 truncate">{p.title}</span>
              <Stepper label={`נשארו ${p.title}`} value={leftOf(p)} max={1000} onChange={(n) => setDraft({ ...draft, left: { ...draft.left, [p.id]: n } })} />
            </div>
          ))}
          {waitingOrders > 0 && <Muted>לא סופרים את הזרים של ההזמנות שעוד לא נאספו.</Muted>}
        </OpenRow>
        <div className="flex min-h-[60px] items-center justify-between gap-2 border-b border-line">
          <span>
            <span className="block">מזומן בקופה</span>
            <span className="block text-sm text-muted-foreground">כולל העודף מהבוקר</span>
          </span>
          <MoneyField label="מזומן בקופה, כולל העודף" field={plainField(cash, (v) => setDraft({ ...draft, cash: v }))} />
        </div>
        <TimeRow label="נסגר ב-" value={at} onChange={(v) => setDraft({ ...draft, at: v || undefined })} />
      </Box>
      <div className="flex-1" />
      <Btn
        className="min-h-14 text-lg"
        disabled={!friday || busy}
        onClick={async () => {
          if (await onClose(Object.fromEntries(list.map((p) => [p.id, leftOf(p)])), cash, at)) clear();
        }}
      >
        {!friday ? "תצוגה: סוגרים בשישי" : busy ? "סוגר…" : saved ? "לשמור את התיקון" : "סגרתי דוכן"}
      </Btn>
    </div>
  );
}

/** After closing: what was written, a way to fix it, and the one who comes to collect. */
export function ClosedStall({ count, busy, onFix, onReopen }: { count: StallCount | null; busy: boolean; onFix: () => void; onReopen: () => void }) {
  const folder = useFolderCall();
  const left = Object.values(count?.counts ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return (
    <Box className="py-0">
      <div className="py-4 text-center">
        <p className="text-xl font-medium text-success">הדוכן נסגר ✓</p>
        {count && (
          <p className="mt-1 text-muted-foreground">
            בשעה {formatTime(count.created_at)} · נשארו {left}
            {count.cash_counted !== null && ` · ${ils(count.cash_counted)} בקופה`}
          </p>
        )}
      </div>
      {folder && (
        <a href={telHref(folder.phone)} className="flex min-h-[52px] items-center justify-between gap-3 border-t border-line">
          <span className="truncate">להתקשר ל{folder.name.replace(/ · .*$/, "")}, שמגיע לאסוף</span>
          <Phone className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        </a>
      )}
      <div className="flex justify-between border-t border-line text-sm">
        <button type="button" onClick={onFix} className="min-h-12 underline underline-offset-2">
          לתקן את הסגירה
        </button>
        <button type="button" disabled={busy} onClick={onReopen} className="min-h-12 underline underline-offset-2 disabled:opacity-50">
          לפתוח שוב
        </button>
      </div>
    </Box>
  );
}
