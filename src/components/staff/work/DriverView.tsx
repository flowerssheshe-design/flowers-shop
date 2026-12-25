"use client";

// The driver on Friday (demo board "נהג"). Two jobs, each on its own:
// "איסוף מהספק": 1. what arrived against what was ordered, "סיימתי לבדוק";
//                2. unloading at the stalls in any order, "הורדתי".
// "פירוק דוכנים": the end of the day, collecting the sellers and equipment, "אספתי".
// Who does both switches between them at the top at any time (owner, 2026-12-25:
// folding was step 3 and stayed hidden until every "הורדתי" was pressed).

import { useEffect, useMemo, useState } from "react";
import { Navigation, Phone } from "lucide-react";
import { wazeUrl } from "@/lib/stalls/nav";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Pill, Quiet, Stepper, Warn, ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime } from "@/lib/staff/work/client";
import type { ReceiptLine } from "./SupplyReceipts";
import { applySubstitute, arrivalSaves, surplusStall } from "@/lib/staff/work/arrivals";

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
  /** Paid per bouquet, for the totals to pay the supplier only (never shown per bouquet). */
  unitPay?: Record<string, number>;
  /** This person's jobs this Friday: bringing (steps 1–2) and folding (step 3). Missing = both. */
  jobs?: { drive: boolean; fold: boolean };
};

type Step = 1 | 2;
type Job = "drive" | "fold";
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
  const jobs = data.jobs ?? { drive: true, fold: true };
  const both = jobs.drive && jobs.fold;
  const auto: Step = checked ? 2 : 1;
  const [picked, setPicked] = useState<Step | null>(null);
  const step = picked ?? auto;
  // Opens on the job of the moment: bringing until everything is dropped, then folding.
  const [pickedJob, setPickedJob] = useState<Job | null>(null);
  const job: Job = !jobs.drive ? "fold" : !jobs.fold ? "drive" : pickedJob ?? (checked && allDropped ? "fold" : "drive");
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
  const titles: Record<Step, string> = { 1: "מה הגיע מהספק", 2: "פיזור לדוכנים" };
  const collectedCount = data.stalls.filter((s) => data.marks?.collected?.[s.id]).length;
  const subs: Record<Step, string> = {
    1: "שלב 1 מתוך 2 · בודקים מה הגיע",
    2: `שלב 2 מתוך 2 · הורדת ב-${droppedCount} מתוך ${data.stalls.length} דוכנים`,
  };

  /** "להתחיל מחדש": every drop and pickup is cancelled, and step 1 opens again. */
  async function startOver() {
    if (!window.confirm("להתחיל מחדש? כל ה\"הורדתי\" וה\"אספתי\" של היום יבוטלו. מה שרשמת שהגיע מהספק נשאר.")) return;
    await run(
      "reset",
      async () => {
        for (const st of data.stalls) {
          if (drops[st.id]) await api("/api/staff/supply/drop", { method: "DELETE", json: { stall_id: st.id } });
          if (data.marks?.collected?.[st.id])
            await api("/api/staff/supply/mark", { method: "POST", json: { kind: "collected", stall_id: st.id, undo: true } });
        }
        try {
          await api("/api/staff/supply/mark", { method: "POST", json: { kind: "supplier_checked", undo: true } });
        } catch {
          // Before migration 061 the mark lives on this phone only.
        }
        try {
          window.localStorage.removeItem(CHECKED_KEY(friday));
        } catch {
          /* ignore */
        }
        setLocalChecked(false);
        setPicked(null);
        setPickedJob(null);
      },
      "התחלנו מחדש",
    );
  }

  const switcher = both ? <JobSwitch job={job} onChange={setPickedJob} /> : null;

  // The end-of-day round, nothing else.
  if (job === "fold") {
    return (
      <>
        <StaffPageHeader title="פירוק דוכנים" sub={`נאספו ${collectedCount} מתוך ${data.stalls.length} דוכנים`} refresh />
        {switcher}
        {jobs.fold ? <Collect data={data} busy={busy} run={run} /> : <Quiet>השבוע לא שובצת לפירוק דוכנים</Quiet>}
      </>
    );
  }

  return (
    <>
      <StaffPageHeader
        title={titles[step]}
        sub={subs[step]}
        refresh
        onBack={step > 1 ? () => setPicked((step - 1) as Step) : undefined}
        actions={
          step < auto ? (
            <Btn tone="outline" small onClick={() => setPicked(null)}>
              לשלב הנוכחי
            </Btn>
          ) : undefined
        }
      />
      {switcher}
      {step === 1 && (
        <Arrivals
          data={data}
          busy={busy === "check"}
          onDone={(saves) =>
            void run(
              "check",
              async () => {
                // More-arrived first (a substitute is in stock before the ordered one goes down).
                for (const { product_id, received_qty, surplus_to } of saves) {
                  await api("/api/staff/supply/lines", { method: "PATCH", json: { product_id, received_qty, surplus_to } });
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
      {step === 2 && !jobs.fold && allDropped && <Muted className="mt-2">סיימת. בסוף היום המקפל אוסף את המוכרים ואת הציוד.</Muted>}
      <div className="mt-4 flex items-center justify-between gap-3 text-sm">
        {step > 1 ? (
          <button type="button" className="min-h-11 underline underline-offset-2" onClick={() => setPicked((step - 1) as Step)}>
            → לשלב הקודם
          </button>
        ) : (
          <span />
        )}
        {(checked || droppedCount > 0) && (
          <button type="button" className="min-h-11 text-muted-foreground underline underline-offset-2" disabled={busy === "reset"} onClick={() => void startOver()}>
            {busy === "reset" ? "מבטל…" : "להתחיל מחדש"}
          </button>
        )}
      </div>
    </>
  );
}

/** "איסוף מהספק | פירוק דוכנים", for whoever does both; looks like the pages' tabs. */
function JobSwitch({ job, onChange }: { job: Job; onChange: (j: Job) => void }) {
  return (
    <div className="mb-3 flex w-fit items-center gap-1 rounded-full bg-black/5 p-1 text-sm" role="group" aria-label="איזו עבודה">
      {(
        [
          ["drive", "איסוף מהספק"],
          ["fold", "פירוק דוכנים"],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={job === key}
          onClick={() => onChange(key)}
          className={cn(
            "inline-flex min-h-11 items-center rounded-full px-4 transition",
            job === key ? "bg-white font-medium shadow-sm" : "text-muted-foreground active:opacity-70",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

type Saves = { product_id: string; received_qty: number; surplus_to?: string }[];

function Arrivals({ data, busy, onDone }: { data: DriverData; busy: boolean; onDone: (saves: Saves) => void }) {
  const start = useMemo(
    () => Object.fromEntries(data.lines.map((l) => [l.product_id, l.received_qty ?? l.qty])) as Record<string, number>,
    [data.lines],
  );
  const [got, setGot] = useState(start);
  // Bouquets that came without being ordered (added here, saved with the rest).
  const [extra, setExtra] = useState<string[]>([]);
  const [adding, setAdding] = useState("");
  // "הגיע אחר במקום": which ordered bouquet, what came instead, how many.
  const [subFor, setSubFor] = useState<string | null>(null);
  const [subTo, setSubTo] = useState("");
  const [subQty, setSubQty] = useState(0);
  const [subs, setSubs] = useState<{ from: string; to: string; n: number }[]>([]);
  // Extra bouquets: which stall gets them (suggested, the driver can change it).
  const [surplusTo, setSurplusTo] = useState<Record<string, string>>({});
  useEffect(() => {
    setGot(start);
    setExtra([]);
    setSubs([]);
    setSurplusTo({});
  }, [start]);
  if (data.source === "forecast") return <Quiet>ההזמנה מהספק עוד לא ננעלה</Quiet>;
  if (data.lines.length === 0 && extra.length === 0) return <Quiet>אין שורות בהזמנה מהספק השבוע</Quiet>;

  const titleOf = (id: string) => data.products.find((p) => p.id === id)?.title ?? data.lines.find((l) => l.product_id === id)?.title ?? "";
  const rows = [
    ...data.lines.map((l) => ({ product_id: l.product_id, title: l.title, qty: l.qty })),
    ...extra.map((id) => ({ product_id: id, title: titleOf(id), qty: 0 })),
  ];
  const notListed = data.products.filter((p) => !rows.some((r) => r.product_id === p.id));
  const short = data.lines.filter((l) => (got[l.product_id] ?? 0) < l.qty);
  const stallIds = data.stalls.map((s) => s.id);
  const surplusOf = (pid: string) => (got[pid] ?? 0) - (start[pid] ?? 0);
  const targetOf = (pid: string) => surplusTo[pid] ?? surplusStall(data.distributedToday ?? {}, pid, stallIds) ?? "";
  const saves: Saves = arrivalSaves(got, start).map((x) =>
    surplusOf(x.product_id) > 0 && targetOf(x.product_id) ? { ...x, surplus_to: targetOf(x.product_id) } : x,
  );

  function addUnordered() {
    if (!adding) return;
    setExtra((x) => [...x, adding]);
    setGot((g) => ({ ...g, [adding]: 1 }));
    setAdding("");
  }

  function openSub(pid: string) {
    const l = data.lines.find((x) => x.product_id === pid);
    setSubFor(pid);
    setSubTo("");
    // What is missing of it, or all of it if nothing is marked missing yet.
    setSubQty(l ? Math.max(1, l.qty - (got[pid] ?? 0)) : 1);
  }

  function applySub() {
    if (!subFor || !subTo || subQty <= 0) return;
    // Mark what came instead: the substitute's own count goes up by the same number.
    const l = data.lines.find((x) => x.product_id === subFor);
    const from = subFor;
    const fromNow = got[from] ?? 0;
    // When the missing ones were already taken off with −, only move the count onto the substitute.
    const base = { ...got, [from]: Math.max(fromNow, Math.min(l?.qty ?? fromNow, fromNow + subQty)) };
    const n = Math.min(subQty, base[from]);
    setGot(applySubstitute(base, from, subTo, n, start[subTo] ?? 0));
    if (!rows.some((r) => r.product_id === subTo)) setExtra((x) => [...x, subTo]);
    setSubs((x) => [...x, { from, to: subTo, n }]);
    setSubFor(null);
  }

  return (
    <div className="flex min-h-[60vh] flex-col gap-2.5">
      <Muted>הוזמן ← כמה הגיע בפועל</Muted>
      <Box className="py-1">
        {rows.map((l) => (
          <div key={l.product_id} className="border-b border-[#ECE8DE] last:border-b-0">
            <Line className="border-b-0">
              <span className="min-w-0">
                <span className="block truncate">
                  {l.title} <span className="text-sm text-muted-foreground">· {l.qty > 0 ? l.qty : "לא הוזמן"}</span>
                </span>
                {l.qty > 0 && subFor !== l.product_id && (
                  <button type="button" onClick={() => openSub(l.product_id)} className="min-h-9 text-sm text-muted-foreground underline underline-offset-2">
                    הגיע אחר במקום
                  </button>
                )}
              </span>
              <Stepper
                label={l.title}
                value={got[l.product_id] ?? 0}
                warn={(got[l.product_id] ?? 0) !== l.qty}
                max={1000}
                onChange={(n) => setGot((g) => ({ ...g, [l.product_id]: n }))}
              />
            </Line>
            {surplusOf(l.product_id) > 0 && stallIds.length > 0 && (
              <div className="flex items-center gap-2 pb-3 text-sm">
                <span className="shrink-0">עודף {surplusOf(l.product_id)} ילך ל:</span>
                <select
                  value={targetOf(l.product_id)}
                  onChange={(e) => setSurplusTo((t) => ({ ...t, [l.product_id]: e.target.value }))}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-[15px]"
                  aria-label={`לאיזה דוכן העודף של ${l.title}`}
                >
                  {data.stalls.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {subFor === l.product_id && (
              <div className="flex flex-wrap items-center gap-2 pb-3">
                <span className="text-sm">במקום {l.title} הגיע</span>
                <select
                  value={subTo}
                  onChange={(e) => setSubTo(e.target.value)}
                  className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-[15px]"
                  aria-label={`מה הגיע במקום ${l.title}`}
                >
                  <option value="">בחרו זר…</option>
                  {data.products
                    .filter((p) => p.id !== l.product_id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                </select>
                <Stepper label={`כמה הגיעו במקום ${l.title}`} value={subQty} min={1} max={1000} onChange={setSubQty} />
                <div className="flex w-full gap-2">
                  <Btn small disabled={!subTo} onClick={applySub}>
                    סימון
                  </Btn>
                  <Btn small tone="outline" onClick={() => setSubFor(null)}>
                    {T.cancel}
                  </Btn>
                </div>
              </div>
            )}
          </div>
        ))}
      </Box>
      {notListed.length > 0 && (
        <div className="flex items-center gap-2">
          <select
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-[15px]"
            aria-label="זר שהגיע ולא הוזמן"
          >
            <option value="">+ הגיע משהו שלא הוזמן…</option>
            {notListed.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <Btn small tone="outline" disabled={!adding} onClick={addUnordered}>
            הוספה
          </Btn>
        </div>
      )}
      {subs.length > 0 && (
        // Decision 9: the customer manager tells the customers whose bouquet changed.
        <Muted>
          {subs.map((x) => `במקום ${x.n} ${titleOf(x.from)} הגיעו ${titleOf(x.to)}`).join(" · ")}. אחראי הלקוחות יעדכן את מי שהזמין.
        </Muted>
      )}
      {short.length > 0 && <Warn>חסרים {short.map((l) => `${l.qty - (got[l.product_id] ?? 0)} ${l.title}`).join(", ")}</Warn>}
      <div className="flex-1" />
      {data.unitPay && <SupplierTotal data={data} got={got} />}
      <Btn disabled={busy} onClick={() => onDone(saves)}>
        {busy ? "שומר…" : "סיימתי לבדוק"}
      </Btn>
    </div>
  );
}

/**
 * "לשלם לספק": what the order costs, and what to pay for what really came
 * (free bouquets not counted). Totals only; the price per bouquet stays hidden.
 */
function SupplierTotal({ data, got }: { data: DriverData; got: Record<string, number> }) {
  const pay = data.unitPay ?? {};
  const free = Object.fromEntries(data.lines.map((l) => [l.product_id, l.free_qty ?? 0]));
  const ordered = data.lines.reduce((s, l) => s + l.qty * (pay[l.product_id] ?? 0), 0);
  const arrived = Object.entries(got).reduce((s, [pid, n]) => s + Math.max(0, n - (free[pid] ?? 0)) * (pay[pid] ?? 0), 0);
  if (ordered <= 0 && arrived <= 0) return null;
  return (
    <Box className="py-1">
      <Line>
        <span>לפי מה שהוזמן</span>
        <span className="tabular-nums">{ils(ordered)}</span>
      </Line>
      <Line className="border-b-0 text-lg font-bold">
        <span>לשלם לספק (לפי מה שהגיע)</span>
        <span className="tabular-nums">{ils(arrived)}</span>
      </Line>
    </Box>
  );
}

/** "נווט" to the stall's written address in Waze (owner, 2026-12-10). */
function NavTo({ stall }: { stall: DriverData["stalls"][number] }) {
  const href = wazeUrl(stall);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`נווט ל${stall.name}`}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#1E2934] active:bg-black/5"
    >
      <Navigation className="h-[18px] w-[18px]" aria-hidden="true" />
    </a>
  );
}

/** Who works at this stall today, each with a quick-call phone icon (owner, 2026-12-10). */
function StallSellers({ data, stallId }: { data: DriverData; stallId: string }) {
  const people = data.scheduled[stallId] ?? [];
  if (people.length === 0) return <span className="shrink-0 text-xs text-muted-foreground">אין מוכר</span>;
  return (
    <span className="flex shrink-0 items-center">
      {people.map((p, i) => {
        const first = p.name.split(" ")[0];
        const tel = p.phone?.replace(/[^\d+]/g, "");
        return (
          <span key={`${p.name}-${i}`} className="flex items-center text-sm">
            <span className="max-w-[6rem] truncate">{first}</span>
            {tel ? (
              <a
                href={`tel:${tel}`}
                aria-label={`חייג ל${first}`}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#1E2934] active:bg-black/5"
              >
                <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
              </a>
            ) : (
              <span className="w-2" />
            )}
          </span>
        );
      })}
    </span>
  );
}

type Run = (id: string, fn: () => Promise<unknown>, done?: string) => Promise<void>;

/**
 * One short row per stall (owner, 2026-12-09): name, how many bouquets, and a
 * small "הורדתי" that turns into "ביטול" once pressed. Tap the name for the list.
 */
function Drops({ data, busy, run }: { data: DriverData; busy: string | null; run: Run }) {
  const titleOf = new Map(data.products.map((p) => [p.id, p.title]));
  const drops = data.drops ?? {};
  const [open, setOpen] = useState<string | null>(null);
  const itemsOf = (stallId: string) =>
    Object.entries(data.distributedToday[stallId] ?? {})
      .filter(([, n]) => n > 0)
      .map(([pid, n]) => ({ pid, title: titleOf.get(pid) ?? "זר", n, reserved: data.reserved?.[stallId]?.[pid] ?? 0 }))
      .sort((a, b) => a.title.localeCompare(b.title, "he"));
  if (data.stalls.length === 0) return <Quiet>אין דוכנים פעילים</Quiet>;
  return (
    <div className="flex flex-col gap-2">
      {data.stalls.map((s) => {
        const items = itemsOf(s.id);
        const total = items.reduce((a, it) => a + it.n, 0);
        const done = drops[s.id];
        const isOpen = open === s.id;
        return (
          <Box key={s.id} className={cn("py-1.5", done && "border-[#B9D3BF] bg-[#E1EDE3]")}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : s.id)}
                aria-expanded={isOpen}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-start"
              >
                <b className="font-medium">{s.name}</b>
                <span className="truncate text-sm text-muted-foreground">
                  {done ? `הורד ${formatTime(done.at)} ✓` : `${total} זרים`}
                </span>
                <span aria-hidden="true" className={cn("text-muted-foreground transition-transform", isOpen && "rotate-180")}>
                  ⌄
                </span>
              </button>
              <NavTo stall={s} />
              <StallSellers data={data} stallId={s.id} />
              {done ? (
                <Btn
                  tone="outline"
                  small
                  disabled={busy === s.id}
                  onClick={() => void run(s.id, () => api("/api/staff/supply/drop", { method: "DELETE", json: { stall_id: s.id } }), `בוטל ב${s.name}`)}
                >
                  ביטול
                </Btn>
              ) : (
                <Btn
                  small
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
              )}
            </div>
            {isOpen && (
              <div className="border-t border-black/5 pb-1">
                {items.length === 0 && <Muted className="py-2">אין מה להוריד</Muted>}
                {items.map((it) => (
                  <Line key={it.pid}>
                    <span>
                      {it.title}
                      {it.reserved > 0 && <span className="text-sm text-muted-foreground"> · {it.reserved} שמורים</span>}
                    </span>
                    <b className="font-medium tabular-nums">{it.n}</b>
                  </Line>
                ))}
              </div>
            )}
          </Box>
        );
      })}
    </div>
  );
}

/**
 * The end-of-day round (owner, 2026-12-20): two lines per stall (name and state;
 * then the seller, the call and "אספתי"), the stalls waiting to be picked up first.
 * No navigation here for now (owner's decision).
 */
function Collect({ data, busy, run }: { data: DriverData; busy: string | null; run: Run }) {
  const collected = data.marks?.collected ?? {};
  const closedAt = data.closedAt ?? {};
  const mark = (stallId: string, undo: boolean) =>
    run(`c-${stallId}`, () => api("/api/staff/supply/mark", { method: "POST", json: { kind: "collected", stall_id: stallId, undo } }));
  const isClosed = (s: DriverData["stalls"][number]) => Boolean(closedAt[s.id]) || s.is_open === false;
  // Waiting (closed, not picked up) first, then still open, then done; keeps the stalls' order inside each.
  const rank = (s: DriverData["stalls"][number]) => (collected[s.id] ? 2 : isClosed(s) ? 0 : 1);
  const stalls = data.stalls.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
  return (
    <div className="flex flex-col gap-2">
      {stalls.map((s) => {
        const done = collected[s.id];
        const closed = isClosed(s);
        const state = done ? "נאסף ✓" : closedAt[s.id] ? `סגר ב-${formatTime(closedAt[s.id])} · מחכה לך` : closed ? "סגר · מחכה לך" : "עוד פתוח";
        return (
          <Box key={s.id} className={cn("py-2.5", done && "border-[#B9D3BF] bg-[#E1EDE3]")}>
            <div className="flex items-baseline justify-between gap-2">
              <b className="min-w-0 truncate font-medium">{s.name}</b>
              <span className={cn("shrink-0 text-sm", !done && closed ? "font-medium text-[#7A3A2A]" : "text-muted-foreground")}>{state}</span>
            </div>
            <div className="mt-1 flex min-h-11 items-center justify-between gap-2">
              <StallSellers data={data} stallId={s.id} />
              {done ? (
                <Btn tone="outline" small disabled={busy === `c-${s.id}`} onClick={() => void mark(s.id, true)}>
                  ביטול
                </Btn>
              ) : (
                closed && (
                  <Btn small disabled={busy === `c-${s.id}`} onClick={() => void mark(s.id, false)}>
                    אספתי
                  </Btn>
                )
              )}
            </div>
          </Box>
        );
      })}
      {data.marks && !data.marks.ready && <Pill tone="warn">כדי לשמור &quot;אספתי&quot; צריך להריץ את מיגרציה 061</Pill>}
    </div>
  );
}
