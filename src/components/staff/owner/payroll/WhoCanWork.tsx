"use client";

// "מי יכול השבוע" under the week plan: who asked to work this Friday, by job.
// A line opens to call them, to put them in an empty place, or to say "not
// this time". Whether someone is in the plan is read from the plan on screen.

import * as React from "react";
import { Muted, Box, Chip, Pill, Warn } from "@/components/staff/ui/kit";
import { sendJson, useStaffJson } from "@/components/staff/owner/shared";
import { ContactIcons } from "@/components/staff/team/ContactIcons";
import { formatPhone } from "@/lib/shop";
import { WORK_TYPE_LABELS } from "@/lib/staff/access";
import { T } from "@/lib/staff/labels";
import type { WeekPlanKind } from "@/lib/staff/owner/week-plan-types";
import { askersByJob, placementsFromPlan, placesFor, type Asker, type WorkRequestsResponse } from "@/lib/staff/work/friday-requests";
import { NEED_064 } from "@/lib/staff/join/m064";
import { FoldRow, Head } from "./FlowParts";

const API = "/api/staff/work-requests";

/** One place of the plan as it is on screen, with changes that are still being saved. */
export type PlanPlace = { key: string; kind: WeekPlanKind; label: string; employeeId: string | null; start: string | null; end: string | null };

export type WorkRequests = ReturnType<typeof useWorkRequests>;

/** The requests of a Friday; null = not known yet. For this list and for the plan's person pickers. */
export function useWorkRequests(friday: string | null) {
  const { data, setData, error, reload } = useStaffJson<WorkRequestsResponse>(friday ? `${API}?friday=${friday}` : null);
  // Moving to another week, the answer of the last one may still be here.
  const mine = data && data.friday === friday ? data : null;

  async function setDeclined(id: string, declined: boolean) {
    if (!friday) return;
    const put = (on: boolean) => setData((d) => (d && d.friday === friday ? { ...d, people: d.people.map((p) => (p.id === id ? { ...p, declined: on } : p)) } : d));
    put(declined);
    try {
      await sendJson(API, "PATCH", { friday, employee_id: id, declined });
    } catch (e) {
      put(!declined);
      throw e;
    }
  }
  return { ready: mine?.ready ?? true, people: mine?.people ?? null, error, reload, setDeclined };
}

export function WhoCanWork({
  requests,
  places,
  readOnly = false,
  onAssign,
}: {
  requests: WorkRequests;
  places: PlanPlace[];
  /** A closed or past week: only to look at. */
  readOnly?: boolean;
  onAssign: (placeKey: string, employeeId: string) => void;
}) {
  const [open, setOpen] = React.useState<string | null>(null);
  const { people, ready, error } = requests;
  const inPlan = React.useMemo(() => placementsFromPlan(places), [places]);
  const groups = React.useMemo(() => askersByJob((people ?? []).filter((p) => !inPlan.has(p.id)).map((p) => ({ ...p, placements: [] }))), [people, inPlan]);

  if (!ready) return <Muted className="px-1 text-warning-ink">{NEED_064}</Muted>;
  if (!people) return error ? <Warn className="px-1">{error}</Warn> : null;
  if (people.length === 0) return readOnly ? null : <Muted className="px-1">עוד אף אחד לא ביקש לעבוד בשישי הזה</Muted>;

  // Whoever got a place is in the plan above, and no longer in this line (owner, 2026-12-30).
  if (groups.length === 0) return null;
  const waiting = people.filter((p) => !p.declined && !inPlan.has(p.id)).length;
  return (
    <section aria-label="מי יכול השבוע" className="flex flex-col gap-2">
      <Head end={waiting === 0 ? "ענינו לכולם" : waiting === 1 ? "אחד מחכה לתשובה" : `${waiting} מחכים לתשובה`}>מי יכול השבוע</Head>
      <Box className="py-0.5">
        {groups.map((g) => (
          <div key={g.job} className="border-t border-line first:border-t-0">
            <div className="pt-2 text-[13px] text-muted-foreground">{WORK_TYPE_LABELS[g.job]}</div>
            <div>
              {g.people.map((p) => {
                const key = `${g.job}:${p.id}`;
                return (
                  <AskerRow
                    key={key}
                    asker={p}
                    at={p.times?.[g.job] ?? null}
                    free={readOnly ? [] : placesFor({ ...p, jobs: [g.job] }, places)}
                    readOnly={readOnly}
                    open={open === key}
                    onToggle={() => setOpen(open === key ? null : key)}
                    onAssign={(place) => {
                      setOpen(null);
                      onAssign(place, p.id);
                    }}
                    onDeclined={(on) => requests.setDeclined(p.id, on)}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </Box>
    </section>
  );
}

/** "יום ג׳ 14:20" */
const askedAt = (iso: string) => {
  const part = (o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", ...o });
  return `${part({ weekday: "short" })} ${part({ day: "numeric", month: "numeric" })} ב-${part({ hour: "2-digit", minute: "2-digit" })}`;
};

function AskerRow({
  asker,
  at,
  free,
  readOnly,
  open,
  onToggle,
  onAssign,
  onDeclined,
}: {
  asker: Asker;
  /** When they asked for this job. */
  at: string | null;
  /** The empty places of this job. */
  free: PlanPlace[];
  readOnly: boolean;
  open: boolean;
  onToggle: () => void;
  onAssign: (placeKey: string) => void;
  onDeclined: (declined: boolean) => Promise<void>;
}) {
  const [failed, setFailed] = React.useState<string | null>(null);

  async function decline(on: boolean) {
    setFailed(null);
    try {
      await onDeclined(on);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : T.saveError);
    }
  }

  return (
    <FoldRow
      title={asker.name}
      sub={at ? `בקשה מ${askedAt(at)}` : undefined}
      end={asker.declined ? <Pill>הפעם לא</Pill> : <Pill tone="wait">מחכה</Pill>}
      open={open}
      onToggle={onToggle}
    >
      <div className="flex items-center justify-between gap-2">
        <bdi dir="ltr" className="tabular-nums">
          {formatPhone(asker.phone)}
        </bdi>
        <span className="-me-2">
          <ContactIcons name={asker.name} phone={asker.phone} />
        </span>
      </div>
      {!readOnly && !asker.declined && (
        <div role="group" aria-label={`לשבץ את ${asker.name}`} className="flex flex-wrap items-center gap-x-1.5">
          {free.length === 0 ? (
            <Muted className="min-w-0 flex-1">אין מקום פנוי לעבודה הזאת</Muted>
          ) : (
            free.map((x) => (
              <Chip key={x.key} on={false} onClick={() => onAssign(x.key)}>
                לשבץ: {x.label}
              </Chip>
            ))
          )}
          <button type="button" onClick={() => void decline(true)} className="ms-auto min-h-11 px-1 text-sm text-attention-ink underline underline-offset-2">
            הפעם לא
          </button>
        </div>
      )}
      {!readOnly && asker.declined && (
        <button type="button" onClick={() => void decline(false)} className="min-h-11 text-sm underline underline-offset-2">
          לבטל את ה&quot;הפעם לא&quot;
        </button>
      )}
      {failed && (
        <div role="alert">
          <Warn>{failed}</Warn>
        </div>
      )}
    </FoldRow>
  );
}
