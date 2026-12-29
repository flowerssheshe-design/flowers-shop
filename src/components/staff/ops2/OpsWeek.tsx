"use client";

// Reading a JSON address with the data the page brought, and who works this
// Friday. (The ops manager's old week screens that were here moved to the pay page.)

import * as React from "react";
import { usePreloaded, useSkipFirstLoad } from "@/components/staff/Preload";
import { useStaffRefresh } from "@/lib/staff/refresh";
import { opsFetch } from "@/lib/staff/ops/client";
import type { ScheduleData } from "@/lib/staff/ops/types";
import { T } from "@/lib/staff/labels";
import { addDays } from "@/lib/staff/week";

export type PayPerson = { id: string; full_name: string; assigned: boolean; amount: number };
export type PayData = { week: string; budget: number | null; allocated: number; closed: boolean; people: PayPerson[] };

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
  useStaffRefresh(load);
  return { data, setData, error, reload: load };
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
