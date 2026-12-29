"use client";

// The pickup person's Friday (owner, 2026-12-28), two jobs, each on its own:
// "איסוף מהספק": what to bring and how much to pay, writes what was paid, and
//   then the round between the stalls with the workers. Nothing to count: the
//   ops manager counts what came.
// "פירוק דוכנים": the end of the day, collecting the sellers and equipment.
// Who does both switches between them at the top at any time.

import { useState } from "react";
import { Navigation, Phone } from "lucide-react";
import { wazeUrl } from "@/lib/stalls/nav";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Muted, Pill, Quiet, ils } from "@/components/staff/ui/kit";
import { CheckMark, Heading, OpenRow } from "@/components/staff/ui/OpenRow";
import { MoneyField, SaveNote, useAutosave } from "@/components/staff/ui/autosave";
import { UndoBar, useUndo } from "@/components/staff/ui/UndoBar";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { israelDate } from "@/lib/staff/week";
import { api, formatTime } from "@/lib/staff/work/client";
import { minutesToClose } from "@/lib/staff/work/friday";
import { useNow } from "@/lib/staff/work/use-now";

export type DriverData = {
  friday?: string;
  source: "supplier" | "forecast";
  lines: { product_id: string; title: string; qty: number }[];
  products: { id: string; title: string }[];
  stalls: { id: string; name: string; location: string | null; is_open?: boolean }[];
  scheduled: Record<string, { name: string; phone?: string | null; start_time: string; end_time: string }[]>;
  distributedToday: Record<string, Record<string, number>>;
  reserved?: Record<string, Record<string, number>>;
  /** The stalls the driver was at (or that opened). */
  drops?: Record<string, { qty: Record<string, number>; at: string; by: string | null }>;
  marks?: { ready: boolean; supplierChecked: boolean; collected: Record<string, string> };
  openedAt?: Record<string, string>;
  closedAt?: Record<string, string>;
  /** "HH:MM" each stall closes at. */
  closesAt?: Record<string, string | null>;
  /** The whole order's price (never per bouquet), and what was paid. */
  toPay?: number;
  paid?: number | null;
  /** This person's jobs this Friday: bringing and folding. Missing = both. */
  jobs?: { drive: boolean; fold: boolean };
};

type Job = "drive" | "fold";
type Stall = DriverData["stalls"][number];

export function DriverView({ data, reload }: { data: DriverData; reload: () => void }) {
  const drops = data.drops ?? {};
  const allDone = data.stalls.length > 0 && data.stalls.every((s) => drops[s.id]);
  const jobs = data.jobs ?? { drive: true, fold: true };
  // Opens on the job of the moment: bringing until the round is done, then folding.
  const [picked, setPicked] = useState<Job | null>(null);
  const job: Job = !jobs.drive ? "fold" : !jobs.fold ? "drive" : (picked ?? (allDone ? "fold" : "drive"));
  const undo = useUndo();
  const collected = data.stalls.filter((s) => data.marks?.collected?.[s.id]).length;
  const visited = data.stalls.filter((s) => drops[s.id]).length;

  return (
    <>
      <StaffPageHeader
        title={job === "drive" ? "איסוף ופיזור" : "פירוק דוכנים"}
        sub={job === "drive" ? `${visited} מתוך ${data.stalls.length} דוכנים` : `נאספו ${collected} מתוך ${data.stalls.length}`}
        refresh
      />
      {jobs.drive && jobs.fold && <JobSwitch job={job} onChange={setPicked} />}
      {job === "drive" ? (
        <>
          <Bring data={data} reload={reload} undo={undo} />
          <Round data={data} reload={reload} undo={undo} />
          {allDone && !jobs.fold && <Muted className="mt-3 px-1">סיימת. בסוף היום המקפל אוסף את המוכרים ואת הציוד.</Muted>}
        </>
      ) : jobs.fold ? (
        <Collect data={data} reload={reload} undo={undo} />
      ) : (
        <Quiet>השבוע לא שובצת לפירוק דוכנים</Quiet>
      )}
      <UndoBar state={undo} />
    </>
  );
}

/** "איסוף מהספק | פירוק דוכנים", for whoever does both; looks like the pages' tabs. */
function JobSwitch({ job, onChange }: { job: Job; onChange: (j: Job) => void }) {
  return (
    <div className="mb-1 flex w-fit items-center gap-1 rounded-full bg-black/5 p-1 text-sm" role="group" aria-label="איזו עבודה">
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
          className={cn("inline-flex min-h-11 items-center rounded-full px-4 transition", job === key ? "bg-white font-medium shadow-sm" : "text-muted-foreground active:opacity-70")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

type Part = { data: DriverData; reload: () => void; undo: ReturnType<typeof useUndo> };

/** What to take from the supplier and how much to pay. Paid: it folds to one line. */
function Bring({ data, reload, undo }: Part) {
  const toPay = data.toPay ?? 0;
  const paid = useAutosave<number | null>({
    value: data.paid ?? null,
    save: (v) => api("/api/staff/supply/paid", { method: "PATCH", json: { paid: v } }),
    onSaved: reload,
    undo,
    undoText: (v) => (v === null ? "הסכום נמחק" : `נשמר ✓ שולמו ${ils(v)}`),
    delay: 900,
  });
  const done = data.paid !== null && data.paid !== undefined;
  const [picked, setPicked] = useState<boolean | null>(null);
  // Stays open while the amount is being typed, and folds when the page is opened again.
  const [startedDone] = useState(done);
  const open = picked ?? !startedDone;
  const total = data.lines.reduce((n, l) => n + l.qty, 0);

  if (data.source === "forecast" || data.lines.length === 0) {
    return (
      <>
        <Heading>מה להביא</Heading>
        <Quiet>{data.source === "forecast" ? "ההזמנה מהספק עוד לא נשלחה" : "לא הוזמנו זרים מהספק השבוע"}</Quiet>
      </>
    );
  }
  return (
    <>
      <Heading end={`${total} זרים`}>מה להביא</Heading>
      <Box className="py-0">
        <OpenRow
          title={
            paid.value !== null && done ? (
              <b className="font-medium text-success">שולמו {ils(paid.value)} ✓</b>
            ) : toPay > 0 ? (
              <>
                לשלם לספק <b className="ms-1 text-2xl font-medium tabular-nums">{ils(toPay)}</b>
              </>
            ) : (
              "הרשימה לספק"
            )
          }
          open={open}
          onToggle={() => setPicked(!open)}
        >
          <ul>
            {data.lines.map((l) => (
              <li key={l.product_id} className="flex min-h-10 items-center justify-between gap-2 border-t border-line">
                <span className="min-w-0 truncate">{l.title}</span>
                <b className="shrink-0 text-lg font-medium tabular-nums">{l.qty}</b>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3">
            <span className="shrink-0">כמה שילמת</span>
            <MoneyField label="כמה שילמת לספק" field={paid} />
            {toPay > 0 && paid.value === null && (
              <Btn small tone="outline" onClick={() => paid.set(toPay, true)}>
                בדיוק {ils(toPay)}
              </Btn>
            )}
            <SaveNote field={paid} />
          </div>
        </OpenRow>
      </Box>
    </>
  );
}

/** "נווט" to the stall's written address in Waze. */
function NavTo({ stall }: { stall: Stall }) {
  const href = wazeUrl(stall);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`נווט ל${stall.name}`} className={ICON}>
      <Navigation className="h-[18px] w-[18px]" aria-hidden="true" />
    </a>
  );
}

const ICON = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-black/5";
const firstName = (name: string) => name.split(" ")[0];

function CallTo({ person }: { person: { name: string; phone?: string | null } }) {
  const tel = person.phone?.replace(/[^\d+]/g, "");
  if (!tel) return null;
  return (
    <a href={`tel:${tel}`} aria-label={`להתקשר ל${firstName(person.name)}`} className={ICON}>
      <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
    </a>
  );
}

/** A mark per stall that shows at once; if it could not be saved it goes back, and says so. */
function useMarks(server: (id: string) => boolean, send: (id: string, on: boolean) => Promise<unknown>, reload: () => void) {
  const { toast } = useToast();
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const forget = (id: string) => setLocal(({ [id]: _gone, ...rest }) => rest);
  async function set(id: string, on: boolean): Promise<boolean> {
    setLocal((m) => ({ ...m, [id]: on }));
    try {
      await send(id, on);
    } catch (e) {
      forget(id);
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
      return false;
    }
    reload();
    // The page's own data takes over a moment later; until then keep what was tapped.
    window.setTimeout(() => forget(id), 2500);
    return true;
  }
  return { isOn: (id: string) => local[id] ?? server(id), waiting: (id: string) => local[id] !== undefined && local[id] !== server(id), set };
}

const sendVisit = (id: string, on: boolean) => api("/api/staff/supply/drop", { method: on ? "POST" : "DELETE", json: { stall_id: id } });
const sendCollected = (id: string, on: boolean) => api("/api/staff/supply/mark", { method: "POST", json: { kind: "collected", stall_id: id, undo: !on } });

/** The round: a line per stall, one mark when done. Tap a stall for who works there and what it gets. */
function Round({ data, reload, undo }: Part) {
  const now = useNow();
  const [open, setOpen] = useState<string | null>(null);
  const drops = data.drops ?? {};
  const marks = useMarks((id) => Boolean(drops[id]), sendVisit, reload);
  const titleOf = new Map(data.products.map((p) => [p.id, p.title]));
  const isFriday = !data.friday || israelDate(now) === data.friday;
  if (data.stalls.length === 0) return <Quiet>אין דוכנים פעילים</Quiet>;
  return (
    <>
      <Heading end={isFriday ? "מסמנים כשסיימתם בדוכן" : "מסמנים ביום שישי"}>הסיבוב בין הדוכנים</Heading>
      <Box className="py-0 pe-1.5">
        {data.stalls.map((s) => {
          const items = Object.entries(data.distributedToday[s.id] ?? {})
            .filter(([, n]) => n > 0)
            .map(([pid, n]) => ({ pid, title: titleOf.get(pid) ?? "זר", n }))
            .sort((a, b) => a.title.localeCompare(b.title, "he"));
          const total = items.reduce((a, it) => a + it.n, 0);
          const people = data.scheduled[s.id] ?? [];
          const on = marks.isOn(s.id);
          return (
            <OpenRow
              key={s.id}
              title={<b className="font-medium">{s.name}</b>}
              sub={
                on && drops[s.id] ? (
                  <span className="text-success">סיימת {formatTime(drops[s.id].at)}</span>
                ) : (
                  `${people.length ? people.map((p) => firstName(p.name)).join(", ") : "אין מוכר"} · ${total} זרים`
                )
              }
              open={open === s.id}
              onToggle={() => setOpen(open === s.id ? null : s.id)}
              actions={
                <>
                  <NavTo stall={s} />
                  <CheckMark
                    word="סיימתי"
                    on={on}
                    disabled={!isFriday || marks.waiting(s.id)}
                    label={on ? `${s.name}: סיימתי. לבטל` : `סיימתי ב${s.name}`}
                    onClick={async () => {
                      if (await marks.set(s.id, !on)) undo.show(on ? `${s.name}: הסימון בוטל` : `${s.name} ✓`, () => marks.set(s.id, on));
                    }}
                  />
                </>
              }
            >
              {people.map((p, i) => (
                <div key={`${p.name}-${i}`} className="flex min-h-11 items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    {p.name} <span className="text-sm text-muted-foreground">מתחיל ב-{p.start_time}</span>
                  </span>
                  <CallTo person={p} />
                </div>
              ))}
              {items.length === 0 ? (
                <Muted>עוד לא חולקו זרים לדוכן הזה</Muted>
              ) : (
                <ul className="text-sm text-muted-foreground">
                  {items.map((it) => (
                    <li key={it.pid} className="flex justify-between gap-2 py-0.5 pe-3">
                      <span className="min-w-0 truncate">{it.title}</span>
                      <span className="shrink-0 tabular-nums">{it.n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </OpenRow>
          );
        })}
      </Box>
    </>
  );
}

/**
 * The end-of-day round: a line per stall, the closed ones that wait first. Past
 * its closing time and still open: it says so, and the seller is one tap away.
 */
function Collect({ data, reload, undo }: Part) {
  const now = useNow();
  const collected = data.marks?.collected ?? {};
  const closedAt = data.closedAt ?? {};
  const marks = useMarks((id) => Boolean(collected[id]), sendCollected, reload);
  const closed = (s: Stall) => s.is_open !== true && Boolean(closedAt[s.id] || data.openedAt?.[s.id]);
  const rank = (s: Stall) => (marks.isOn(s.id) ? 2 : closed(s) ? 0 : 1);
  const stalls = data.stalls
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
    .map((x) => x.s);
  if (stalls.length === 0) return <Quiet>אין דוכנים פעילים</Quiet>;
  return (
    <>
      <Box className="mt-3 py-0 pe-1.5">
        {stalls.map((s) => {
          const on = marks.isOn(s.id);
          const people = data.scheduled[s.id] ?? [];
          const at = data.closesAt?.[s.id];
          const late = !on && s.is_open === true && (minutesToClose(data.friday ?? "", at, now) ?? 1) <= 0;
          const state = on
            ? "נאסף"
            : closed(s)
              ? closedAt[s.id]
                ? `סגר ב-${formatTime(closedAt[s.id])}, מחכה לך`
                : "סגר, מחכה לך"
              : late
                ? `עוד לא סגר (${at})`
                : s.is_open
                  ? at
                    ? `פתוח עד ${at}`
                    : "עוד פתוח"
                  : "עוד לא נפתח";
          return (
            <OpenRow
              key={s.id}
              title={<b className="font-medium">{s.name}</b>}
              sub={
                <span className={cn(on && "text-success", late && "text-attention-ink")}>
                  {state}
                  {people.length > 0 && <span className="text-muted-foreground"> · {people.map((p) => firstName(p.name)).join(", ")}</span>}
                </span>
              }
              open={false}
              actions={
                <>
                  {!on && people.map((p, i) => <CallTo key={`${p.name}-${i}`} person={p} />)}
                  {(closed(s) || on) && (
                    <CheckMark
                      word="אספתי"
                      on={on}
                      disabled={marks.waiting(s.id)}
                      label={on ? `${s.name} נאסף. לבטל` : `אספתי את ${s.name}`}
                      onClick={async () => {
                        if (await marks.set(s.id, !on)) undo.show(on ? `${s.name}: הסימון בוטל` : `${s.name} נאסף ✓`, () => marks.set(s.id, on));
                      }}
                    />
                  )}
                </>
              }
            />
          );
        })}
      </Box>
      <Muted className="mt-2 px-1">אוספים דוכן אחרי שהמוכר סגר.</Muted>
      {data.marks && !data.marks.ready && <Pill tone="warn">כדי לסמן איסוף צריך להריץ את מיגרציה 061</Pill>}
    </>
  );
}
