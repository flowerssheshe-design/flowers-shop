"use client";

// The ops manager's tasks of the week shown in the plan: what was done, by whom
// and when. The owner adds and takes off tasks here; going back a week shows its list.

import * as React from "react";
import { Plus, X } from "lucide-react";
import { Box, Chip, Muted, Warn } from "@/components/staff/ui/kit";
import { sendJson, useStaffJson } from "@/components/staff/owner/shared";
import { T } from "@/lib/staff/labels";
import { formatDateTime } from "@/lib/staff/work/client";
import { NEED_068, type WeekTask, type WeekTasksResponse } from "@/lib/staff/work/week-tasks";
import { cn } from "@/lib/utils";
import { Head } from "./FlowParts";

const API = "/api/staff/week-tasks";

export const useWeekTasks = (week: string) => useStaffJson<WeekTasksResponse>(`${API}?week=${week}`);

/** `source` + `bare`: inside a row of "השבוע", which has the heading and the count itself. */
export function WeekTasks({ week, readOnly, source, bare = false }: { week: string; /** A past week: only to look at. */ readOnly: boolean; source?: ReturnType<typeof useWeekTasks>; bare?: boolean }) {
  const own = useStaffJson<WeekTasksResponse>(source ? null : `${API}?week=${week}`);
  const { data, error, reload } = source ?? own;
  const [adding, setAdding] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [every, setEvery] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [off, setOff] = React.useState<WeekTask | null>(null);
  React.useEffect(() => {
    if (!off) return;
    const t = window.setTimeout(() => setOff(null), 7000);
    return () => window.clearTimeout(t);
  }, [off]);

  // Moving to another week, the answer of the last one may still be here.
  if (!data || data.week !== week) return error ? <Warn className="px-1">{error}</Warn> : null;
  if (!data.ready) return <Muted className="px-1 text-warning-ink">{NEED_068}</Muted>;
  if (readOnly && data.tasks.length === 0) return null;

  async function run(work: () => Promise<unknown>): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setFailed(null);
    try {
      await work();
      await reload();
      return true;
    } catch (e) {
      setFailed(e instanceof Error ? e.message : T.saveError);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < 2) return;
    if (await run(() => sendJson(API, "POST", { title: title.trim(), week, every }))) {
      setTitle("");
      setAdding(false);
    }
  }
  async function remove(t: WeekTask) {
    if (await run(() => sendJson(API, "DELETE", { id: t.id, week }))) setOff(t);
  }
  async function back(t: WeekTask) {
    if (await run(() => sendJson(API, "DELETE", { id: t.id, week, back: t.every ? "every" : "once" }))) setOff(null);
  }

  const done = data.tasks.filter((t) => t.done).length;
  return (
    <section aria-label="משימות מנהל התפעול" className="flex flex-col gap-2">
      {!bare && <Head end={data.tasks.length > 0 ? `${done} מתוך ${data.tasks.length} בוצעו` : undefined}>משימות מנהל התפעול</Head>}
      <Box className={bare ? "rounded-none border-0 bg-transparent p-0" : "py-0.5"}>
        {data.tasks.map((t) => (
          <div key={t.id} className="flex min-h-[52px] items-center gap-3 border-b border-line last:border-b-0">
            <span
              aria-hidden="true"
              className={cn(
                "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-sm leading-none",
                t.done ? "border-success bg-success text-white" : "border-sand text-transparent",
              )}
            >
              ✓
            </span>
            <span className="min-w-0 flex-1 py-1.5">
              <span className="block">{t.title}</span>
              {t.equipment && data.equipment.items.length > 0 && <span className="block text-sm text-muted-foreground">{data.equipment.items.join(", ")}</span>}
              <span className="block text-sm text-muted-foreground">
                {t.done ? [t.done.by, formatDateTime(t.done.at)].filter(Boolean).join(" · ") : readOnly ? "לא סומן" : t.every ? "עוד לא · כל שבוע" : "עוד לא · רק השבוע"}
              </span>
            </span>
            {!readOnly && (
              <button
                type="button"
                aria-label={`להוריד: ${t.title}`}
                disabled={busy}
                onClick={() => void remove(t)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-accent disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
        {off && (
          <div role="status" className="flex min-h-11 items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate">ירד: {off.title}</span>
            <button type="button" disabled={busy} onClick={() => void back(off)} className="min-h-11 shrink-0 px-2 font-medium underline underline-offset-2">
              ביטול
            </button>
          </div>
        )}
        {!readOnly && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="flex min-h-12 w-full items-center gap-2 text-start">
            <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
            משימה חדשה
          </button>
        )}
        {!readOnly && adding && (
          <form onSubmit={(e) => void add(e)} className="py-2">
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="מה צריך לעשות?"
                aria-label="משימה חדשה"
                className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-white px-3 text-base outline-none focus:border-primary"
              />
              <button
                type="submit"
                aria-label="להוסיף משימה"
                disabled={busy || title.trim().length < 2}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white disabled:opacity-40"
              >
                <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>
            <div className="flex gap-x-2 pt-1">
              <Chip on={every} onClick={() => setEvery(true)}>
                כל שבוע
              </Chip>
              <Chip on={!every} onClick={() => setEvery(false)}>
                רק השבוע
              </Chip>
            </div>
          </form>
        )}
      </Box>
      {failed && <Warn className="px-1">{failed}</Warn>}
    </section>
  );
}
