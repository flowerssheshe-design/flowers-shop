"use client";

// The ops manager's "השבוע" tab (demo boards "מנהל תפעול – לשוניות" 1 and
// "– משימות"): who works this Friday and for how much against the budget,
// the two weekly tasks, and each task on its own screen.

import * as React from "react";
import { usePreloaded, useSkipFirstLoad } from "@/components/staff/Preload";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Bar, Box, Btn, Chip, InkBox, Line, Muted, Pill, Quiet, Warn, ils } from "@/components/staff/ui/kit";
import { opsFetch } from "@/lib/staff/ops/client";
import type { ScheduleData, Shift } from "@/lib/staff/ops/types";
import { T } from "@/lib/staff/labels";
import { addDays } from "@/lib/staff/week";
import { SplitTask } from "./SplitTask";
import { scheduleDone, splitDone, type SplitStatusInput } from "@/lib/staff/ops/task-status";

export type PayPerson = { id: string; full_name: string; assigned: boolean; amount: number };
export type PayData = { week: string; budget: number | null; allocated: number; closed: boolean; people: PayPerson[] };

const HOURS = { stall: { start: "09:00", end: "14:00" }, supply: { start: "07:00", end: "09:00" }, fold: { start: "14:00", end: "16:00" } };

export function useJson<R>(url: string) {
  // Starts from the data the page sent along, if any (no fetch at first).
  const initial = usePreloaded<R>(url);
  const skipFirst = useSkipFirstLoad(initial);
  const [data, setData] = React.useState<R | null>(initial?.data ?? null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(async () => {
    try {
      setData(await opsFetch<R>(url));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : T.loadError);
    }
  }, [url]);
  React.useEffect(() => {
    if (skipFirst(url) === "skip") return;
    void load();
  }, [load, skipFirst, url]);
  return { data, error, reload: load };
}

function friday(d: ScheduleData) {
  return addDays(d.weekStart, 5);
}

/** Who is where this Friday: stall sellers, the driver, the courier. */
export function fridayTeam(d: ScheduleData) {
  const day = friday(d);
  const shifts = d.shifts.filter((s) => s.work_date === day);
  const name = new Map(d.employees.map((e) => [e.id, e.full_name]));
  const stalls = d.stalls
    .filter((s) => s.is_active)
    .map((s) => {
      const sh = shifts.filter((x) => x.shift_type === "stall" && x.stall_id === s.id);
      return { stall: s, shifts: sh, people: sh.map((x) => ({ id: x.employee_id, name: name.get(x.employee_id) ?? "" })) };
    });
  const supply = shifts.filter((x) => x.shift_type === "supply");
  const fold = shifts.filter((x) => x.shift_type === "fold");
  return {
    day,
    stalls,
    driver: supply[0] ? { id: supply[0].employee_id, name: name.get(supply[0].employee_id) ?? "", shifts: supply } : null,
    /** End of Friday: takes the sellers and equipment back (no one set = the driver does it). */
    folder: fold[0] ? { id: fold[0].employee_id, name: name.get(fold[0].employee_id) ?? "", shifts: fold } : null,
    courier: d.courierId ? { id: d.courierId, name: name.get(d.courierId) ?? "" } : null,
  };
}

export function OpsWeek() {
  const sched = useJson<ScheduleData>("/api/staff/schedule");
  // Both are this week's: they load together, not one after the other.
  const pay = useJson<PayData>("/api/staff/schedule/pay");
  const [task, setTask] = React.useState<null | "schedule" | "split">(null);
  const preSplit = usePreloaded<SplitStatusInput>("/api/staff/inventory/split");
  const [splitIsDone, setSplitDone] = React.useState<boolean | null>(preSplit ? splitDone(preSplit.data) : null);
  // The latest split answer: the split task opens full with it, then refreshes.
  const [splitData, setSplitData] = React.useState<unknown>(preSplit?.data ?? null);
  const splitFirst = useSkipFirstLoad(preSplit);

  React.useEffect(() => {
    // Again after each task closes; not at first when the page brought it.
    if (task === null && splitFirst("/api/staff/inventory/split") === "skip") return;
    opsFetch<SplitStatusInput>("/api/staff/inventory/split")
      .then((d) => {
        setSplitData(d);
        setSplitDone(splitDone(d));
      })
      .catch(() => setSplitDone(null));
  }, [task, splitFirst]);

  if (task === "schedule" && sched.data) {
    return (
      <ScheduleTask
        data={sched.data}
        pay={pay.data}
        onBack={() => {
          setTask(null);
          void sched.reload();
          void pay.reload();
        }}
      />
    );
  }
  if (task === "split") return <SplitTask initial={splitData} onBack={() => setTask(null)} />;

  const d = sched.data;
  const header = <StaffPageHeader title="השבוע" sub={d ? `לשישי ${fmtDay(friday(d))}` : undefined} />;
  if (!d) return (
    <>
      {header}
      {sched.error && <Quiet>{sched.error}</Quiet>}
    </>
  );

  const team = fridayTeam(d);
  const amountOf = new Map((pay.data?.people ?? []).map((p) => [p.id, p.amount]));
  const lines: { label: string; amount: string; warn?: boolean }[] = [];
  for (const s of team.stalls) {
    if (s.people.length === 0) lines.push({ label: s.stall.name, amount: "חסר מוכר", warn: true });
    for (const p of s.people) lines.push({ label: `${p.name} · ${s.stall.name}`, amount: ils(amountOf.get(p.id) ?? 0) });
  }
  const folder = team.folder ?? team.driver;
  if (team.driver && folder?.id === team.driver.id) lines.push({ label: `${team.driver.name} · איסוף ופירוק`, amount: "קבוע" });
  else {
    if (team.driver) lines.push({ label: `${team.driver.name} · איסוף מהספק`, amount: "קבוע" });
    if (folder) lines.push({ label: `${folder.name} · פירוק דוכנים`, amount: "קבוע" });
  }
  if (team.courier) lines.push({ label: `${team.courier.name} · שליח`, amount: ils(amountOf.get(team.courier.id) ?? 0) });
  const scheduleIsDone = scheduleDone(team);
  const budget = pay.data?.budget ?? null;
  const used = pay.data?.allocated ?? 0;

  return (
    <>
      {header}
      <div className="flex flex-col gap-2.5 lg:max-w-2xl">
        <InkBox>
          <div className="flex justify-between text-sm text-[#C9CED6]">
            <span>תקציב שכר</span>
            <span>{budget === null ? "עוד לא נקבע" : `${ils(used)} מתוך ${ils(budget)}`}</span>
          </div>
          <div className="my-2">
            <Bar onDark value={budget ? used / budget : 0} />
          </div>
          {lines.map((l, i) => (
            <div key={i} className={l.warn ? "flex justify-between py-1 text-[#E9C9C1]" : "flex justify-between py-1"}>
              <span>{l.label}</span>
              <span>{l.amount}</span>
            </div>
          ))}
        </InkBox>
        <Box className="py-1">
          <button type="button" className="block w-full text-start" onClick={() => setTask("schedule")}>
            <Line>
              <span>שיבוץ עובדים</span>
              {scheduleIsDone ? <Pill tone="ok">בוצע</Pill> : <Pill>ראשון</Pill>}
            </Line>
          </button>
          <button type="button" className="block w-full text-start" onClick={() => setTask("split")}>
            <Line>
              <span>חלוקה לדוכנים</span>
              {splitIsDone ? <Pill tone="ok">בוצע</Pill> : <Pill>חמישי</Pill>}
            </Line>
          </button>
        </Box>
      </div>
    </>
  );
}

export function fmtDay(iso: string) {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
}

type Slot = { key: string; label: string; kind: "stall" | "supply" | "fold" | "courier"; stallId: string | null; current: string | null; shifts: Shift[] };

/** "שיבוץ לשישי": a person and pay per slot, inside the owner's budget. The driver's pay is set by the owner ("קבוע"). */
/**
 * The owner's "שיבוץ": the same Friday scheduling as the ops manager's task,
 * as its own page. After saving it stays here with the fresh data.
 */
export function FridaySchedule({ footer }: { footer?: React.ReactNode }) {
  const sched = useJson<ScheduleData>("/api/staff/schedule");
  const pay = useJson<PayData>("/api/staff/schedule/pay");
  const [round, setRound] = React.useState(0);
  if (!sched.data)
    return (
      <>
        <StaffPageHeader title="שיבוץ לשישי" />
        <Quiet>{sched.error ?? "טוען…"}</Quiet>
      </>
    );
  return (
    <>
      <ScheduleTask
        key={round}
        data={sched.data}
        pay={pay.data}
        onSaved={() => {
          void Promise.all([sched.reload(), pay.reload()]).then(() => setRound((r) => r + 1));
        }}
      />
      {footer}
    </>
  );
}

/** Driver and folder have the owner's fixed rate, not an amount from the budget. */
const fixedPay = (kind: Slot["kind"]) => kind === "supply" || kind === "fold";

function ScheduleTask({
  data,
  pay,
  onBack,
  onSaved,
}: {
  data: ScheduleData;
  pay: PayData | null;
  /** Leave the task; without it the header's back button goes back a page. */
  onBack?: () => void;
  /** After saving; without it, saving leaves the task (onBack). */
  onSaved?: () => void;
}) {
  const { toast } = useToast();
  const team = fridayTeam(data);
  const slots: Slot[] = [
    ...team.stalls.map((s) => ({
      key: s.stall.id,
      label: s.stall.name,
      kind: "stall" as const,
      stallId: s.stall.id,
      current: s.people[0]?.id ?? null,
      shifts: s.shifts,
    })),
    { key: "supply", label: "איסוף מהספק", kind: "supply", stallId: null, current: team.driver?.id ?? null, shifts: team.driver?.shifts ?? [] },
    { key: "fold", label: "פירוק דוכנים", kind: "fold", stallId: null, current: team.folder?.id ?? null, shifts: team.folder?.shifts ?? [] },
    { key: "courier", label: "שליח", kind: "courier", stallId: null, current: team.courier?.id ?? null, shifts: [] },
  ];
  // No folder set yet: the driver folds too (shown, and saved with the schedule).
  const [who, setWho] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(slots.map((s) => [s.key, s.current ?? (s.kind === "fold" ? team.driver?.id ?? "" : "")])),
  );
  const amountOf = new Map((pay?.people ?? []).map((p) => [p.id, p.amount]));
  const [amounts, setAmounts] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(slots.filter((s) => s.current && !fixedPay(s.kind)).map((s) => [s.key, String(amountOf.get(s.current!) ?? "")])),
  );
  const [saving, setSaving] = React.useState(false);
  // Which stalls take website pickups / send out deliveries this week (decision 13; stays as last week until changed).
  const flagsOf = (s: (typeof data.stalls)[number]) => ({ pickup: s.is_pickup_point === true, delivery: s.is_delivery_point === true });
  const [points, setPoints] = React.useState<Record<string, { pickup: boolean; delivery: boolean }>>(() =>
    Object.fromEntries(data.stalls.map((s) => [s.id, flagsOf(s)])),
  );

  const active = data.employees.filter((e) => e.is_active);
  const canDo = (kind: Slot["kind"]) =>
    active.filter((e) =>
      kind === "stall"
        ? e.work_types.includes("stall_seller") || e.roles.includes("ops_manager")
        : kind === "supply"
          ? e.work_types.includes("supply_runner")
          : kind === "fold"
            ? e.work_types.includes("folder") || e.work_types.includes("supply_runner")
          : e.work_types.includes("courier"),
    );
  const picked = new Set(Object.values(who).filter(Boolean));
  const free = active.filter((e) => !picked.has(e.id) && e.role === "worker").map((e) => e.full_name.split(" ")[0]);
  const budget = pay?.budget ?? null;
  // Pay outside this screen (people with money but no slot here) still counts.
  const elsewhere = (pay?.people ?? []).filter((p) => !picked.has(p.id)).reduce((a, p) => a + p.amount, 0);
  const total = elsewhere + slots.filter((s) => !fixedPay(s.kind) && who[s.key]).reduce((a, s) => a + (Number(amounts[s.key]) || 0), 0);

  async function save() {
    setSaving(true);
    try {
      // Each slot is its own change: they are saved together, not one after the other.
      const extra: Promise<unknown>[] = [];
      for (const st of data.stalls) {
        const was = flagsOf(st);
        const now = points[st.id] ?? was;
        const body: Record<string, boolean> = {};
        if (now.pickup !== was.pickup) body.is_pickup_point = now.pickup;
        if (now.delivery !== was.delivery) body.is_delivery_point = now.delivery;
        if (Object.keys(body).length) extra.push(opsFetch(`/api/staff/stalls/${st.id}`, { method: "PATCH", body }));
      }
      async function saveSlot(s: Slot) {
      const next = who[s.key] || null;
      if (next === s.current) return;
      if (s.kind === "courier") {
        await opsFetch("/api/staff/schedule/courier", { method: "PUT", body: { week: data.weekStart, employee_id: next } });
        return;
      }
      const hours = s.shifts[0] ? { start: s.shifts[0].start_time.slice(0, 5), end: s.shifts[0].end_time.slice(0, 5) } : HOURS[s.kind];
      await Promise.all(s.shifts.map((sh) => opsFetch(`/api/staff/schedule/${sh.id}`, { method: "DELETE" })));
      if (next) {
        await opsFetch("/api/staff/schedule", {
          method: "POST",
          body: { work_date: team.day, start_time: hours.start, end_time: hours.end, shift_type: s.kind, stall_id: s.stallId, employee_id: next },
        });
      }
      }
      let foldFailed = false;
      await Promise.all([
        ...extra,
        ...slots.map(async (s) => {
          if (s.kind === "fold") {
            // Folding needs migration 062: without it the rest still saves.
            try {
              await saveSlot(s);
            } catch {
              foldFailed = true;
            }
            return;
          }
          await saveSlot(s);
        }),
      ]);
      // Pay: re-read who can get money now, keep everyone else's amount.
      const fresh = await opsFetch<PayData>(`/api/staff/schedule/pay?week=${data.weekStart}`);
      if (fresh.budget !== null) {
        const mine = new Map<string, number>();
        for (const s of slots) if (!fixedPay(s.kind) && who[s.key]) mine.set(who[s.key], (mine.get(who[s.key]) ?? 0) + (Number(amounts[s.key]) || 0));
        await opsFetch("/api/staff/schedule/pay", {
          method: "POST",
          body: { week: data.weekStart, allocations: fresh.people.map((p) => ({ employee_id: p.id, amount: mine.has(p.id) ? mine.get(p.id)! : p.amount })) },
        });
      }
      toast(
        foldFailed
          ? { title: "השיבוץ נשמר, בלי פירוק הדוכנים: צריך להריץ את מיגרציה 062", variant: "error" }
          : { title: "השיבוץ נשמר", variant: "success" },
      );
      (onSaved ?? onBack)?.();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <StaffPageHeader title="שיבוץ לשישי" sub={fmtDay(team.day)} onBack={onBack} refresh={false} />
      <div className="flex min-h-[60vh] flex-col gap-2.5 lg:min-h-0 lg:max-w-2xl">
        <div className="flex justify-between text-[15px]">
          <span>תקציב {budget === null ? "—" : ils(budget)}</span>
          <span className={budget !== null && total > budget ? "text-[#7A3A2A]" : ""}>
            נשאר {budget === null ? "—" : ils(budget - total)}
          </span>
        </div>
        <Box className="py-1">
          {slots.map((s) => {
            const options = canDo(s.kind);
            return (
              <Line key={s.key}>
                <div className="min-w-0">
                  <div>{s.label}</div>
                  <select
                    value={who[s.key]}
                    onChange={(e) => {
                      const v = e.target.value;
                      // By default the driver also folds: the folder follows the driver unless set apart.
                      setWho((w) => (s.kind === "supply" && (!w.fold || w.fold === w.supply) ? { ...w, supply: v, fold: v } : { ...w, [s.key]: v }));
                    }}
                    aria-label={`מי ב${s.label}`}
                    className={`-ms-1 max-w-[11rem] bg-transparent text-sm ${who[s.key] ? "text-muted-foreground" : "text-[#7A3A2A]"}`}
                  >
                    <option value="">לבחור</option>
                    {options.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.full_name}
                      </option>
                    ))}
                  </select>
                  {s.kind === "stall" && s.stallId && points[s.stallId] && (
                    <div className="flex gap-1.5">
                      {(
                        [
                          ["pickup", "איסוף מהאתר"],
                          ["delivery", "משלוחים"],
                        ] as const
                      ).map(([k, label]) => (
                        <Chip
                          key={k}
                          on={points[s.stallId!][k]}
                          onClick={() => setPoints((p) => ({ ...p, [s.stallId!]: { ...p[s.stallId!], [k]: !p[s.stallId!][k] } }))}
                        >
                          {label}
                        </Chip>
                      ))}
                    </div>
                  )}
                </div>
                {fixedPay(s.kind) ? (
                  <Muted>קבוע</Muted>
                ) : who[s.key] ? (
                  <span className="flex items-center gap-1 font-medium">
                    ₪
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={amounts[s.key] ?? ""}
                      onChange={(e) => setAmounts((a) => ({ ...a, [s.key]: e.target.value }))}
                      aria-label={`שכר ${s.label}`}
                      className="w-16 min-h-11 rounded-md border border-border bg-white px-1 py-1 text-center tabular-nums"
                    />
                  </span>
                ) : (
                  <Muted>—</Muted>
                )}
              </Line>
            );
          })}
        </Box>
        {free.length > 0 && <Muted>פנויים: {free.join(", ")}</Muted>}
        {budget === null && <Warn>הבעלים עוד לא קבע תקציב לשבוע</Warn>}
        {budget !== null && total > budget && <Warn>עברת את התקציב ב-{ils(total - budget)}</Warn>}
        <div className="flex-1" />
        <Btn disabled={saving || (budget !== null && total > budget)} onClick={() => void save()}>
          {saving ? "שומר…" : "שמור"}
        </Btn>
      </div>
    </>
  );
}
