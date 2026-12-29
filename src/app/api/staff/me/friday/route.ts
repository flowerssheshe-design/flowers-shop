import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole } from "@/lib/staff/access";
import { requireStaff } from "@/lib/staff/guard";
import { NEED_064, missing064 } from "@/lib/staff/join/m064";
import { isoDate } from "@/lib/staff/ops/schemas";
import { jsonError, notConfigured, parseBody, serverError } from "@/lib/staff/ops/http";
import type { StaffEmployee } from "@/lib/staff/session";
import { israelDate } from "@/lib/staff/week";
import {
  JOB_ORDER,
  NOT_THIS_TIME,
  allowedJobs,
  checkMyRequest,
  comingFridays,
  fridayState,
  jobTimesFor,
  type MyFriday,
  type MyFridaysResponse,
  type RequestRow,
} from "@/lib/staff/work/friday-requests";
import { addOffers } from "@/lib/staff/work/friday-offers-server";
import { loadPlacements, noJobTimes, readRequests } from "@/lib/staff/work/friday-requests-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

type Admin = ReturnType<typeof createAdminClient>;

/** Owners make the plan; they don't ask. */
const jobsOf = (me: StaffEmployee) => (hasRole(me, "owner") ? [] : allowedJobs(JOB_ORDER, me.work_types));

async function loadMine(admin: Admin, me: StaffEmployee, fridays: string[]): Promise<{ ready: boolean; fridays: MyFriday[]; rows: Map<string, RequestRow> }> {
  const [requests, placements] = await Promise.all([
    readRequests((columns) => admin.from("work_requests").select(columns).eq("employee_id", me.id).in("work_date", fridays)),
    loadPlacements(admin, fridays, me.id),
  ]);
  const ready = !missing064(requests.error);
  if (requests.error && ready) throw requests.error;
  const rows = new Map(((requests.data ?? []) as unknown as RequestRow[]).map((r) => [String(r.work_date).slice(0, 10), r]));
  const jobs = jobsOf(me);
  return {
    ready,
    rows,
    fridays: fridays.map((date) => {
      const mine = placements.get(date)?.get(me.id) ?? [];
      const row = rows.get(date);
      const asked = allowedJobs(row?.work_types, jobs);
      const state = fridayState(row, mine);
      // Every job they asked for was taken off them since: nothing is asked any more.
      return { date, placements: mine, state: state === "waiting" && asked.length === 0 ? "none" : state, jobs: state === "waiting" ? asked : [] };
    }),
  };
}

/** The coming Friday and the one after: what I asked for, and where I work. */
export async function GET() {
  const guard = await requireStaff("me");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const me = guard.session.employee;
  const jobs = jobsOf(me);
  if (jobs.length === 0) return NextResponse.json({ ready: true, jobs, fridays: [] } satisfies MyFridaysResponse);
  try {
    const admin = createAdminClient();
    const { ready, fridays } = await loadMine(admin, me, comingFridays(israelDate()));
    // Asking still works when the pay can't be read.
    const full = await addOffers(admin, me.id, jobs, fridays).catch((e) => (console.error("me friday offers:", e), fridays));
    return NextResponse.json({ ready, jobs, fridays: full } satisfies MyFridaysResponse);
  } catch (e) {
    return serverError(e, "me friday GET");
  }
}

const Body = z.object({ friday: isoDate, jobs: z.array(z.string().max(40)).max(10) });

/** Saves which jobs I can do on a Friday; an empty list takes the request back. The same list again changes nothing. */
export async function PUT(req: Request) {
  const guard = await requireStaff("me");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  const body = await parseBody(req, Body);
  if (!body.ok) return body.response;
  const me = guard.session.employee;
  const { friday } = body.data;
  try {
    const admin = createAdminClient();
    const now = await loadMine(admin, me, [friday]);
    if (!now.ready) return jsonError(NEED_064, 409);
    const row = now.rows.get(friday);
    const checked = checkMyRequest({ today: israelDate(), friday, jobs: body.data.jobs, registered: jobsOf(me), state: now.fridays[0].state });
    if (!checked.ok) return jsonError(checked.error, checked.status);
    const jobs = checked.jobs;

    const table = () => admin.from("work_requests");
    const active = row?.status === "open" || row?.status === "accepted";
    if (jobs.length > 0) {
      const at = new Date().toISOString();
      const open = { status: "open", work_types: jobs, decided_by: null, decided_at: null };
      // Each job by when it was asked for; without migration 067 the request has one time.
      let times: Record<string, unknown> = { job_times: jobTimesFor(jobs, row, at) };
      // Changing the jobs keeps the place in the line; asking again after taking it back is a new request.
      const change = active ? open : { ...open, created_at: at };
      // Never over an answer the owner gave in this very moment.
      const update = () => table().update({ ...change, ...times }).eq("employee_id", me.id).eq("work_date", friday).neq("status", "declined").select("status");
      let res = await update();
      if (noJobTimes(res.error)) {
        times = {};
        res = await update();
      }
      if (!res.error && res.data.length === 0) {
        const made = await table().insert({ employee_id: me.id, work_date: friday, status: "open", work_types: jobs, ...times });
        if (made.error?.code === "23505") {
          res = await update();
          if (!res.error && res.data.length === 0) return jsonError(NOT_THIS_TIME, 409);
        } else if (made.error) throw made.error;
      }
      if (res.error) throw res.error;
    } else if (active) {
      const { error } = await table().update({ status: "cancelled" }).eq("employee_id", me.id).eq("work_date", friday).in("status", ["open", "accepted"]);
      if (error) throw error;
    }
    const saved: MyFriday = { date: friday, state: jobs.length > 0 ? "waiting" : "none", jobs, placements: [] };
    return NextResponse.json({ friday: saved });
  } catch (e) {
    if (missing064(e as { message?: string })) return jsonError(NEED_064, 409);
    return serverError(e, "me friday PUT");
  }
}
