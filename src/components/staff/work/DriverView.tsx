"use client";

// The driver on Friday (demo board "נהג"): three steps in order.
// 1. What arrived from the supplier against what was ordered, "סיימתי לבדוק".
// 2. Unloading at the stalls in any order: a card per stall, "הורדתי".
// 3. End of the day: collect the equipment and the seller, "אספתי".

import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, CallLink, Line, Muted, Pill, Quiet, Stepper, Warn } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime } from "@/lib/staff/work/client";
import type { ReceiptLine } from "./SupplyReceipts";

export type DriverData = {
  friday?: string;
  source: "supplier" | "forecast";
  lines: (ReceiptLine & { picked_up: boolean })[];
  products: { id: string; title: string }[];
  stalls: { id: string; name: string; location: string | null; is_open?: boolean }[];
  scheduled: Record<string, { name: string; phone?: string | null; start_time: string; end_time: string }[]>;
  distributedToday: Record<string, Record<string, number>>;
  reserved?: Record<string, Record<string, number>>;
  drops?: Record<string, { qty: Record<string, number>; at: string; by: string | null }>;
  marks?: { ready: boolean; supplierChecked: boolean; collected: Record<string, string> };
  closedAt?: Record<string, string>;
};

type Step = 1 | 2 | 3;
const CHECKED_KEY = (friday: string) => `staff.driver.checked.${friday}`;

export function DriverView({ data, reload }: { data: DriverData; reload: () => void }) {
  const { toast } = useToast();
  const friday = data.friday ?? "";
  const [localChecked, setLocalChecked] = useState(false);
  useEffect(() => {
    try {
      setLocalChecked(window.localStorage.getItem(CHECKED_KEY(friday)) === "1");
    } catch {
      /* ignore */
    }
  }, [friday]);

  const checked = data.marks?.supplierChecked || localChecked;
  const drops = data.drops ?? {};
  const allDropped = data.stalls.length > 0 && data.stalls.every((s) => drops[s.id]);
  const auto: Step = !checked ? 1 : !allDropped ? 2 : 3;
  const [picked, setPicked] = useState<Step | null>(null);
  const step = picked ?? auto;
  const [busy, setBusy] = useState<string | null>(null);

  async function run(id: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(id);
    try {
      await fn();
      if (done) toast({ title: done, variant: "success" });
      reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(null);
    }
  }

  const droppedCount = data.stalls.filter((s) => drops[s.id]).length;
  const titles: Record<Step, string> = { 1: "מה הגיע מהספק", 2: "פיזור לדוכנים", 3: "החזרה" };
  const subs: Record<Step, string> = {
    1: "שלב 1 מתוך 3",
    2: `שלב 2 מתוך 3 · ${droppedCount} מתוך ${data.stalls.length}`,
    3: "שלב 3 מתוך 3",
  };

  return (
    <>
      <StaffPageHeader
        title={titles[step]}
        sub={subs[step]}
        refresh
        onBack={step > 1 ? () => setPicked((step - 1) as Step) : undefined}
        actions={
          step < 3 && step < auto ? (
            <Btn tone="outline" small onClick={() => setPicked(null)}>
              לשלב הנוכחי
            </Btn>
          ) : step < 3 && (step === 2 ? allDropped : checked) ? (
            <Btn tone="outline" small onClick={() => setPicked((step + 1) as Step)}>
              לשלב הבא
            </Btn>
          ) : undefined
        }
      />
      {step === 1 && (
        <Arrivals
          data={data}
          busy={busy === "check"}
          onDone={(changes) =>
            void run(
              "check",
              async () => {
                for (const [product_id, received_qty] of Object.entries(changes)) {
                  await api("/api/staff/supply/lines", { method: "PATCH", json: { product_id, received_qty } });
                }
                try {
                  await api("/api/staff/supply/mark", { method: "POST", json: { kind: "supplier_checked" } });
                } catch {
                  // Before migration 061 the mark lives on this phone only.
                }
                try {
                  window.localStorage.setItem(CHECKED_KEY(friday), "1");
                } catch {
                  /* ignore */
                }
                setLocalChecked(true);
                setPicked(null);
              },
              "נשמר",
            )
          }
        />
      )}
      {step === 2 && <Drops data={data} busy={busy} run={run} />}
      {step === 3 && <Collect data={data} busy={busy} run={run} />}
    </>
  );
}

function Arrivals({ data, busy, onDone }: { data: DriverData; busy: boolean; onDone: (changes: Record<string, number>) => void }) {
  const start = useMemo(
    () => Object.fromEntries(data.lines.map((l) => [l.product_id, l.received_qty ?? l.qty])) as Record<string, number>,
    [data.lines],
  );
  const [got, setGot] = useState(start);
  useEffect(() => setGot(start), [start]);
  if (data.source === "forecast") return <Quiet>ההזמנה מהספק עוד לא ננעלה</Quiet>;
  if (data.lines.length === 0) return <Quiet>אין שורות בהזמנה מהספק השבוע</Quiet>;
  const short = data.lines.filter((l) => (got[l.product_id] ?? 0) < l.qty);
  const changes = Object.fromEntries(Object.entries(got).filter(([pid, n]) => n !== start[pid]));
  return (
    <div className="flex min-h-[60vh] flex-col gap-2.5">
      <Muted>הוזמן ← כמה הגיע בפועל</Muted>
      <Box className="py-1">
        {data.lines.map((l) => (
          <Line key={l.product_id}>
            <span className="min-w-0 truncate">
              {l.title} <span className="text-sm text-muted-foreground">· {l.qty}</span>
            </span>
            <Stepper
              label={l.title}
              value={got[l.product_id] ?? 0}
              warn={(got[l.product_id] ?? 0) !== l.qty}
              max={1000}
              onChange={(n) => setGot((g) => ({ ...g, [l.product_id]: n }))}
            />
          </Line>
        ))}
      </Box>
      {short.length > 0 && <Warn>חסרים {short.map((l) => `${l.qty - (got[l.product_id] ?? 0)} ${l.title}`).join(", ")}</Warn>}
      <div className="flex-1" />
      <Btn disabled={busy} onClick={() => onDone(changes)}>
        {busy ? "שומר…" : "סיימתי לבדוק"}
      </Btn>
    </div>
  );
}

function sellerOf(data: DriverData, stallId: string) {
  return (data.scheduled[stallId] ?? [])[0] ?? null;
}

type Run = (id: string, fn: () => Promise<unknown>, done?: string) => Promise<void>;

function Drops({ data, busy, run }: { data: DriverData; busy: string | null; run: Run }) {
  const titleOf = new Map(data.products.map((p) => [p.id, p.title]));
  const drops = data.drops ?? {};
  const todo = data.stalls.filter((s) => !drops[s.id]);
  const done = data.stalls.filter((s) => drops[s.id]);
  const itemsOf = (stallId: string) =>
    Object.entries(data.distributedToday[stallId] ?? {})
      .filter(([, n]) => n > 0)
      .map(([pid, n]) => ({ pid, title: titleOf.get(pid) ?? "זר", n, reserved: data.reserved?.[stallId]?.[pid] ?? 0 }))
      .sort((a, b) => a.title.localeCompare(b.title, "he"));
  if (data.stalls.length === 0) return <Quiet>אין דוכנים פעילים</Quiet>;
  return (
    <div className="flex flex-col gap-2.5">
      {todo.map((s, i) => {
        const seller = sellerOf(data, s.id);
        const items = itemsOf(s.id);
        return (
          <Box key={s.id}>
            <div className="flex items-center justify-between gap-2">
              <b className="font-medium">{s.name}</b>
              {seller && <CallLink phone={seller.phone}>חייג ל{seller.name.split(" ")[0]}</CallLink>}
            </div>
            {i === 0 ? (
              items.map((it) => (
                <Line key={it.pid}>
                  <span>
                    {it.title}
                    {it.reserved > 0 && <span className="text-sm text-muted-foreground"> · {it.reserved} שמורים</span>}
                  </span>
                  <b className="text-lg font-medium tabular-nums">{it.n}</b>
                </Line>
              ))
            ) : (
              <Muted className="mt-1">{items.map((it) => `${it.title} ${it.n}`).join(" · ") || "אין מה להוריד"}</Muted>
            )}
            <Btn
              className="mt-2"
              disabled={busy === s.id}
              onClick={() =>
                void run(
                  s.id,
                  () =>
                    api("/api/staff/supply/drop", {
                      method: "POST",
                      json: { stall_id: s.id, items: items.map((it) => ({ product_id: it.pid, qty: it.n })) },
                    }),
                  `הורד ב${s.name}`,
                )
              }
            >
              הורדתי
            </Btn>
          </Box>
        );
      })}
      {done.map((s) => (
        <Box key={s.id} className="flex items-center justify-between border-[#B9D3BF] bg-[#E1EDE3] text-[#2D5A3A]">
          <b className="font-medium">{s.name}</b>
          <span>הורד {formatTime(drops[s.id].at)} ✓</span>
        </Box>
      ))}
    </div>
  );
}

function Collect({ data, busy, run }: { data: DriverData; busy: string | null; run: Run }) {
  const collected = data.marks?.collected ?? {};
  const closedAt = data.closedAt ?? {};
  const todo = data.stalls.filter((s) => !collected[s.id]);
  const done = data.stalls.filter((s) => collected[s.id]);
  return (
    <div className="flex flex-col gap-2.5">
      <Muted>לאסוף מכל דוכן את הציוד ואת המוכר</Muted>
      {todo.map((s) => {
        const seller = sellerOf(data, s.id);
        const closed = closedAt[s.id] || s.is_open === false;
        return (
          <Box key={s.id}>
            <div className="flex items-center justify-between gap-2">
              <b className="font-medium">{s.name}</b>
              {seller && <CallLink phone={seller.phone}>חייג ל{seller.name.split(" ")[0]}</CallLink>}
            </div>
            <Muted className="mt-1">{closedAt[s.id] ? `הדוכן נסגר ב-${formatTime(closedAt[s.id])}` : closed ? "הדוכן סגור" : "עוד פתוח"}</Muted>
            {closed && (
              <Btn
                className="mt-2"
                disabled={busy === `c-${s.id}`}
                onClick={() => void run(`c-${s.id}`, () => api("/api/staff/supply/mark", { method: "POST", json: { kind: "collected", stall_id: s.id } }))}
              >
                אספתי
              </Btn>
            )}
          </Box>
        );
      })}
      {done.map((s) => (
        <Box key={s.id} className={cn("flex items-center justify-between border-[#B9D3BF] bg-[#E1EDE3] text-[#2D5A3A]")}>
          <b className="font-medium">{s.name}</b>
          <button
            type="button"
            className="min-h-11 text-sm underline underline-offset-2"
            disabled={busy === `c-${s.id}`}
            onClick={() =>
              void run(`c-${s.id}`, () => api("/api/staff/supply/mark", { method: "POST", json: { kind: "collected", stall_id: s.id, undo: true } }))
            }
          >
            נאסף ✓ · ביטול
          </button>
        </Box>
      ))}
      {data.marks && !data.marks.ready && <Pill tone="warn">כדי לשמור &quot;אספתי&quot; צריך להריץ את מיגרציה 061</Pill>}
    </div>
  );
}
