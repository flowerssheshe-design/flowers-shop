"use client";

// "אני יכול לעבוד בשישי" in the personal area: a line for each of the two
// coming Fridays. One tap asks, the same tap takes it back, until the owner
// puts the person in the plan. It saves by itself.

import * as React from "react";
import { FoldRow, Head } from "@/components/staff/owner/payroll/FlowParts";
import { SaveNote, useAutosave } from "@/components/staff/ui/autosave";
import { Check } from "lucide-react";
import { Box, Chip, Muted, Pill, ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { WORK_TYPE_LABELS, type WorkType } from "@/lib/staff/access";
import { api, useStaffData } from "@/lib/staff/work/client";
import type { Offer, OfferRate } from "@/lib/staff/work/friday-offers";
import { JOB_KIND, type MyFriday, type MyFridaysResponse } from "@/lib/staff/work/friday-requests";

const URL = "/api/staff/me/friday";
const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

const DEMO_OFFERS: Offer[] = [
  { job: "stall_seller", start: "09:00", end: "14:00", rate: { type: "hourly", rate: 35 }, amount: 175 },
  { job: "folder", start: "14:00", end: "16:00", rate: { type: "hourly", rate: 35 }, amount: 70 },
];

/** What the owner sees when looking as a worker. */
const DEMO: MyFridaysResponse = {
  ready: true,
  jobs: ["stall_seller", "folder"],
  fridays: [
    { date: "2027-01-01", state: "scheduled", jobs: ["stall_seller"], placements: [{ kind: "stall", label: "דוכן לדוגמה", start: "09:00", end: "14:00", rate: { type: "hourly", rate: 35 }, amount: 175 }] },
    { date: "2027-01-08", state: "none", jobs: [], placements: [], offers: DEMO_OFFERS },
  ],
};

export function FridayRequest({ demo = false }: { demo?: boolean }) {
  const { data: mine, error, reload } = useStaffData<MyFridaysResponse>(demo ? null : URL);
  const [example, setExample] = React.useState(DEMO);
  const data = demo ? example : mine;
  // undefined = not touched yet: the first Friday they can still ask for is open.
  const [picked, setPicked] = React.useState<string | null | undefined>(undefined);
  const open = picked === undefined ? (data?.fridays.find((f) => f.state === "none" || f.state === "waiting")?.date ?? null) : picked;

  if (!data) {
    if (!error) return null;
    return (
      <Box className="flex items-center justify-between gap-2 py-0.5">
        <Muted>לא הצלחנו לטעון את ימי שישי</Muted>
        <button type="button" onClick={() => void reload()} className="min-h-11 shrink-0 text-sm underline underline-offset-2">
          לנסות שוב
        </button>
      </Box>
    );
  }
  // Owners, workers with no job yet, and before migration 064.
  if (!data.ready || data.jobs.length === 0) return null;

  return (
    <section aria-label="אני יכול לעבוד בשישי" className="flex flex-col gap-2">
      <Head>אני יכול לעבוד בשישי</Head>
      <Box className="py-0.5">
        {data.fridays.map((f, i) => (
          <FridayRow
            key={f.date}
            friday={f}
            jobs={data.jobs}
            next={i === 0}
            open={open === f.date}
            onToggle={() => setPicked(open === f.date ? null : f.date)}
            reload={() => void (demo ? undefined : reload(true))}
            demo={demo ? (jobs) => setExample((d) => ({ ...d, fridays: d.fridays.map((x) => (x.date === f.date ? { ...x, jobs } : x)) })) : undefined}
          />
        ))}
      </Box>
      {data.fridays.some((f) => f.offers && (f.state === "none" || f.state === "waiting")) && <Muted className="px-1">השעות והשכר משוערים, והסופי נקבע בשיבוץ.</Muted>}
    </section>
  );
}

/** "₪35 לשעה" / "₪150 ליום". */
const rateText = (r: OfferRate) => `${ils(r.rate)} ${r.type === "hourly" ? "לשעה" : "ליום"}`;

/** From when to when, and the pay by the hour. */
function Terms({ start, end, rate, amount, courier }: { start: string | null; end: string | null; rate?: OfferRate | null; amount?: number | null; courier: boolean }) {
  // A pay for the whole day is the expected sum itself: not written twice.
  const pay = rate && !(rate.type === "per_shift" && amount != null) ? rateText(rate) : null;
  const when =
    start && end ? (
      <bdi dir="ltr" className="tabular-nums">
        {start}–{end}
      </bdi>
    ) : courier ? (
      "שעות לפי המשלוחים"
    ) : null;
  return (
    <span className="block whitespace-nowrap">
      {when}
      {when && pay && " · "}
      {pay}
    </span>
  );
}

/** "צפוי ₪175", or that the pay is not set yet. */
function Expected({ amount }: { amount: number | null }) {
  if (amount === null) return <span className="text-[13px] text-muted-foreground">השכר עוד לא נקבע</span>;
  return (
    <span className="whitespace-nowrap">
      <span className="text-[13px] text-muted-foreground">צפוי </span>
      <b className="font-medium tabular-nums">{ils(amount)}</b>
    </span>
  );
}

function FridayRow({
  friday,
  jobs,
  next,
  open,
  onToggle,
  reload,
  demo,
}: {
  friday: MyFriday;
  /** Every job I am registered for. */
  jobs: WorkType[];
  next: boolean;
  open: boolean;
  onToggle: () => void;
  reload: () => void;
  /** Only a look: kept on the screen, nothing is sent. */
  demo?: (jobs: WorkType[]) => void;
}) {
  const field = useAutosave<WorkType[]>({
    value: friday.jobs,
    save: async (v) => {
      if (demo) return demo(v);
      try {
        await api(URL, { method: "PUT", json: { friday: friday.date, jobs: v }, keepalive: true });
      } catch (e) {
        reload(); // the owner may have decided meanwhile
        throw e;
      }
    },
    onSaved: reload,
  });
  const title = (
    <>
      שישי <bdi className="tabular-nums">{dm(friday.date)}</bdi>
    </>
  );

  if (friday.state === "scheduled") {
    return (
      <FoldRow
        title={title}
        sub={
          <span className="flex min-w-0 flex-col">
            {friday.placements.map((p, i) => (
              <span key={i} className="mt-0.5 block">
                <span className="block truncate text-foreground">{p.kind === "stall" ? `${WORK_TYPE_LABELS.stall_seller} · ${p.label}` : p.label}</span>
                <Terms start={p.start} end={p.end} rate={p.rate} amount={p.amount} courier={p.kind === "courier"} />
                {p.amount != null && p.amount > 0 && <Expected amount={p.amount} />}
              </span>
            ))}
          </span>
        }
        end={<Pill tone="ok">יש עבודה ✓</Pill>}
      />
    );
  }
  if (friday.state === "declined") return <FoldRow title={title} sub="הפעם לא צריך, תודה" end={<Pill>הפעם לא</Pill>} />;

  const offerOf = (j: WorkType) => friday.offers?.find((o) => o.job === j);
  const mine = field.value;
  const asked = mine.length > 0;
  const set = (v: WorkType[]) => field.set(v, true);
  const failed = field.status === "error";
  const jobNames = mine.map((j) => WORK_TYPE_LABELS[j]).join(", ");
  const quiet = asked ? (jobs.length === 1 ? "מחכים לתשובה" : jobNames) : next ? "השישי הקרוב" : "בשבוע שאחרי";
  const sub = field.status === "saving" ? "שומר…" : field.status === "saved" ? <span className="text-success">{asked ? "נשמר ✓" : "הבקשה בוטלה ✓"}</span> : quiet;

  // One job: nothing to choose, so the tap is on the line itself.
  if (jobs.length === 1) {
    const offer = offerOf(jobs[0]);
    const quietNow = field.status !== "saving" && field.status !== "saved";
    return (
      <FoldRow
        title={title}
        sub={
          <span className="flex min-w-0 flex-col">
            <span className="block truncate text-foreground">{WORK_TYPE_LABELS[jobs[0]]}</span>
            {offer && <Terms start={offer.start} end={offer.end} rate={offer.rate} amount={offer.amount} courier={JOB_KIND[offer.job] === "courier"} />}
            {offer && <Expected amount={offer.amount} />}
            {failed ? <SaveNote field={field} /> : (!quietNow || asked || !offer) && <span>{sub}</span>}
          </span>
        }
        end={
          <Chip on={asked} onClick={() => set(asked ? [] : jobs)}>
            <span className="sr-only">שישי {dm(friday.date)}: </span>
            {asked ? "ביקשתי ✓" : "אפשר לשבץ אותי"}
          </Chip>
        }
      />
    );
  }
  return (
    <FoldRow
      title={title}
      sub={failed ? <span className="text-attention-ink">לא נשמר</span> : open || !asked ? sub : jobNames}
      end={asked ? <Pill tone="wait">מחכים לתשובה</Pill> : open ? undefined : <span className="text-sm">לבחור</span>}
      open={open}
      onToggle={onToggle}
    >
      <Muted>מסמנים כל מה שאפשר לעשות באותו יום</Muted>
      <div role="group" aria-label={`מה אפשר לעשות בשישי ${dm(friday.date)}`} className="flex flex-col">
        {jobs.map((j) => {
          const on = mine.includes(j);
          const offer = offerOf(j);
          return (
            <button
              key={j}
              type="button"
              aria-pressed={on}
              onClick={() => set(on ? mine.filter((x) => x !== j) : [...mine, j])}
              className="flex min-h-14 items-center gap-3 border-t border-line py-2 text-start first:border-t-0"
            >
              <span
                aria-hidden="true"
                className={cn("grid size-6 shrink-0 place-items-center rounded-full border", on ? "border-primary bg-primary text-white" : "border-muted-foreground/50")}
              >
                {on && <Check className="size-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium leading-5">{WORK_TYPE_LABELS[j]}</span>
                {offer && (
                  <span className="block text-[13px] leading-[18px] text-muted-foreground">
                    <Terms start={offer.start} end={offer.end} rate={offer.rate} amount={offer.amount} courier={JOB_KIND[j] === "courier"} />
                  </span>
                )}
              </span>
              {offer && (
                <span className="shrink-0">
                  <Expected amount={offer.amount} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {failed && <SaveNote field={field} />}
      {asked && (
        <button type="button" onClick={() => set([])} className="min-h-11 text-sm underline underline-offset-2">
          לבטל את הבקשה
        </button>
      )}
    </FoldRow>
  );
}
