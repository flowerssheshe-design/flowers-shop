import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, israelDate } from "@/lib/staff/week";
import { comingFridays, weekOfFriday } from "@/lib/staff/work/friday-requests";

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
let employee: Row;
/** Runs once, right before the next write: what someone else did meanwhile. */
let meanwhile: (() => void) | null = null;

/** Just enough of the Supabase client: filters, update, and an insert with the table's key. */
function from(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let change: Row | null = null;
  const q = {
    select: () => q,
    update: (v: Row) => ((change = v), q),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), q),
    in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
    insert: async (v: Row) => {
      meanwhile?.();
      meanwhile = null;
      if (db[table].some((r) => r.employee_id === v.employee_id && r.work_date === v.work_date)) return { error: { code: "23505" } };
      db[table].push({ created_at: "now", ...v });
      return { error: null };
    },
    then: (done: (r: unknown) => unknown) => {
      if (!db[table]) return Promise.resolve(done({ data: null, error: { code: "PGRST205", message: `no table ${table}` } }));
      const rows = db[table].filter((r) => filters.every((f) => f(r)));
      if (change) rows.forEach((r) => Object.assign(r, change));
      return Promise.resolve(done({ data: rows.map((r) => ({ ...r })), error: null }));
    },
  };
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));
vi.mock("@/lib/staff/guard", () => ({ requireStaff: async () => ({ ok: true, session: { employee } }) }));
vi.mock("@/lib/staff/ops/http", async (original) => ({ ...(await original<object>()), notConfigured: () => null }));

vi.mock("@/lib/staff/work/friday-offers-server", () => ({ addOffers: async () => Promise.reject(new Error("no pay table")) }));

import { GET, PUT } from "./route";

const [F, NEXT] = comingFridays(israelDate());
const put = async (jobs: string[], friday = F) => {
  const res = await PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ friday, jobs }) }));
  return { status: res.status, body: await res.json() };
};
const request = () => db.work_requests.find((r) => r.work_date === F);

beforeEach(() => {
  employee = { id: "e1", full_name: "נועה", role: "worker", roles: [], work_types: ["stall_seller", "folder"] };
  meanwhile = null;
  db.work_requests = [];
  db.shifts = [];
  db.week_assignments = [];
});

describe("my Friday requests", () => {
  it("asks, changes and takes back; the place in the line stays while it is open", async () => {
    expect((await put(["folder"])).body.friday).toMatchObject({ state: "waiting", jobs: ["folder"] });
    await put(["folder", "stall_seller"]);
    expect(db.work_requests).toHaveLength(1);
    expect(request()).toMatchObject({ status: "open", work_types: ["stall_seller", "folder"], created_at: "now" });
    expect((await put([])).body.friday).toMatchObject({ state: "none", jobs: [] });
    expect(request()?.status).toBe("cancelled");
    await put(["folder"]);
    expect(request()).toMatchObject({ status: "open" });
    expect(request()?.created_at).not.toBe("now");
  });
  it("only their own jobs, and only the two coming Fridays", async () => {
    expect((await put(["courier"])).status).toBe(403);
    expect((await put(["folder"], addDays(NEXT, 7))).status).toBe(400);
    expect((await put(["folder"], addDays(F, -7))).status).toBe(400);
    expect((await put(["folder"], NEXT)).status).toBe(200);
    employee.roles = ["owner"];
    expect((await put(["folder"])).status).toBe(403);
    expect(db.work_requests).toHaveLength(1);
  });
  it("once in the schedule, or told no, nothing changes", async () => {
    db.shifts = [{ employee_id: "e1", work_date: F, start_time: "09:00:00", end_time: "14:00:00", shift_type: "stall", stalls: { name: "צפון" } }];
    expect((await put(["folder"])).status).toBe(409);
    const seen = await (await GET()).json();
    expect(seen.fridays[0]).toMatchObject({ state: "scheduled", placements: [{ label: "צפון", start: "09:00", end: "14:00" }] });
    db.shifts = [];
    db.week_assignments = [{ assignment: "courier", week_start: weekOfFriday(F), employee_id: "e1" }];
    expect((await put(["folder"])).status).toBe(409);
    db.week_assignments = [];
    db.work_requests = [{ employee_id: "e1", work_date: F, status: "declined", work_types: ["folder"], created_at: "1" }];
    expect((await put(["folder"])).status).toBe(409);
    expect(request()?.status).toBe("declined");
  });
  it("two taps at once are one request; an answer given meanwhile stays", async () => {
    meanwhile = () => db.work_requests.push({ employee_id: "e1", work_date: F, status: "open", work_types: ["stall_seller"], created_at: "1" });
    expect((await put(["folder"])).status).toBe(200);
    expect(db.work_requests).toHaveLength(1);
    expect(request()?.work_types).toEqual(["folder"]);

    db.work_requests = [];
    meanwhile = () => db.work_requests.push({ employee_id: "e1", work_date: F, status: "declined", work_types: ["folder"], created_at: "1" });
    expect((await put(["folder"])).status).toBe(409);
    expect(request()?.status).toBe("declined");
  });
  it("before migration 064 the page still loads, and saving says why not", async () => {
    delete db.work_requests;
    expect(await (await GET()).json()).toMatchObject({ ready: false, fridays: [{ state: "none" }, { state: "none" }] });
    const res = await put(["folder"]);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("064");
  });
});
