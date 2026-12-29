"use client";

// "מהלך השבוע": the ops manager's checklist (owner, 2026-12-29). A tap marks a
// task, a second tap takes it back; the owner sees the marks in the week plan.

import * as React from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Muted, Quiet, Warn } from "@/components/staff/ui/kit";
import { CheckMark, OpenRow } from "@/components/staff/ui/OpenRow";
import { Some } from "@/components/staff/ui/Some";
import { useKept } from "@/components/staff/work/StallDay";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { addDays } from "@/lib/staff/week";
import { api, formatDateTime, useStaffData } from "@/lib/staff/work/client";
import { NEED_068, type WeekTask, type WeekTasksResponse } from "@/lib/staff/work/week-tasks";

const URL = "/api/staff/week-tasks";
const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

/** What to check, item by item, for every stall. The ticks stay on this phone; the last one finishes the task. */
function Equipment({ week, items, stalls, onAll }: { week: string; items: string[]; stalls: string[]; onAll: () => void }) {
  const [have, setHave] = useKept<string[]>(`staff.week.equipment.${week}`, []);
  return (
    <div className="pb-3">
      <p className="text-sm text-muted-foreground">
        {stalls.length > 1 ? `לכל אחד מ-${stalls.length} הדוכנים: ` : "לדוכן: "}
        {stalls.join(", ")}
      </p>
      <ul aria-label="ציוד לדוכנים">
        {items.map((name) => {
          const on = have.includes(name);
          return (
            <li key={name} className="flex min-h-[52px] items-center justify-between gap-2 border-t border-line">
              <span className={cn(on && "text-muted-foreground")}>{name}</span>
              <CheckMark
                word="יש"
                on={on}
                label={on ? `${name}: יש. לבטל` : `יש ${name}`}
                onClick={() => {
                  const next = on ? have.filter((x) => x !== name) : [...have, name];
                  setHave(next);
                  if (items.every((x) => next.includes(x))) onAll();
                }}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function OpsWeekTasks() {
  const { data, error, reload } = useStaffData<WeekTasksResponse>(URL, 60_000);
  const { toast } = useToast();
  // What was tapped shows at once; it goes when the server's answer has it.
  const [tapped, setTapped] = React.useState<Record<string, boolean>>({});
  const [reading, setReading] = React.useState(false);
  const running = React.useRef(new Set<string>());

  if (!data) {
    return (
      <>
        <StaffPageHeader title="מהלך השבוע" />
        <Quiet>
          {error ?? "טוען…"}
          {error && (
            <Btn tone="outline" small className="mx-auto mt-3" onClick={() => void reload()}>
              לנסות שוב
            </Btn>
          )}
        </Quiet>
      </>
    );
  }

  const isDone = (t: WeekTask) => tapped[t.id] ?? t.done !== null;
  const done = data.tasks.filter(isDone).length;

  async function mark(t: WeekTask) {
    if (running.current.has(t.id) || !data) return;
    running.current.add(t.id);
    const on = !isDone(t);
    setTapped((x) => ({ ...x, [t.id]: on }));
    try {
      await api(URL, { method: "PATCH", json: { id: t.id, week: data.week, done: on } });
      await reload(true);
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      running.current.delete(t.id);
      setTapped(({ [t.id]: _, ...rest }) => rest);
    }
  }

  return (
    <>
      <StaffPageHeader title="מהלך השבוע" sub={`לקראת שישי ${dm(addDays(data.week, 5))}`} />
      <div className="flex flex-col gap-2.5 lg:max-w-2xl">
        {!data.ready && <Warn>{NEED_068}</Warn>}
        {data.ready && data.tasks.length === 0 && <Quiet>אין משימות השבוע</Quiet>}
        {data.tasks.length > 0 && (
          <>
            <p className={cn("px-1", done === data.tasks.length ? "text-success" : "text-muted-foreground")}>
              {done === data.tasks.length ? "הכל מוכן ✓" : `${done} מתוך ${data.tasks.length} מוכנים`}
            </p>
            <Box className="py-0">
              {data.tasks.map((t) => {
                const on = isDone(t);
                return (
                  <div key={t.id} className="border-b border-line last:border-b-0">
                    <div className="flex min-h-[60px] items-center gap-2">
                      <span className="min-w-0 flex-1 py-2">
                        <span className={cn("block", on && "text-muted-foreground")}>{t.title}</span>
                        {on && t.done && <span className="block text-sm text-muted-foreground">{[t.done.by, formatDateTime(t.done.at)].filter(Boolean).join(" · ")}</span>}
                      </span>
                      {/* The equipment finishes by its last item. */}
                      {(on || !t.equipment || data.equipment.items.length === 0) && (
                        <button
                          type="button"
                          aria-label={`סיימתי: ${t.title}`}
                          aria-pressed={on}
                          onClick={() => void mark(t)}
                          className={cn("h-12 min-w-[6rem] shrink-0 rounded-xl border px-3 text-base font-medium", on ? "border-success bg-success text-white" : "border-input bg-white")}
                        >
                          {on ? "בוצע ✓" : "סיימתי"}
                        </button>
                      )}
                    </div>
                    {t.equipment && !on && data.equipment.items.length > 0 && <Equipment week={data.week} items={data.equipment.items} stalls={data.equipment.stalls} onAll={() => void mark(t)} />}
                    {t.greetings &&
                      !on &&
                      (data.greetings.length === 0 ? (
                        <Muted className="pb-3">אין עדיין הזמנות עם ברכה</Muted>
                      ) : (
                        <OpenRow title={<span className="text-[15px]">מה לכתוב</span>} end={data.greetings.length} open={reading} onToggle={() => setReading(!reading)}>
                          <Some
                            list={data.greetings}
                            row={(g) => (
                              <div key={g.id} className="border-t border-line py-2">
                                <span className="block text-sm text-muted-foreground">להזמנה של {g.name}</span>
                                <span className="block whitespace-pre-line break-words">{g.text}</span>
                              </div>
                            )}
                          />
                        </OpenRow>
                      ))}
                  </div>
                );
              })}
            </Box>
          </>
        )}
      </div>
    </>
  );
}
