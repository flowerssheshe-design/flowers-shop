import { describe, expect, it } from "vitest";
import {
  allowedJobs,
  askedFirst,
  askersByJob,
  askersOf,
  checkMyRequest,
  comingFridays,
  fridayState,
  jobTimesFor,
  isFriday,
  placementsFrom,
  placementsFromPlan,
  placesFor,
  type Placement,
  type RequestRow,
} from "./friday-requests";

const F = "2027-01-01";
const shift = (employee_id: string, shift_type: string, over = {}) => ({ employee_id, work_date: F, start_time: "09:00:00", end_time: "14:00:00", shift_type, stall_name: null, ...over });
const at = (label: string): Placement => ({ kind: "stall", label, start: "09:00", end: "14:00" });

describe("which Fridays", () => {
  it("the coming one and the next, from any day; Friday itself counts, Saturday doesn't", () => {
    expect(comingFridays("2026-12-27")).toEqual([F, "2027-01-08"]);
    expect(comingFridays("2026-12-31")).toEqual([F, "2027-01-08"]);
    expect(comingFridays(F)).toEqual([F, "2027-01-08"]);
    expect(comingFridays("2027-01-02")).toEqual(["2027-01-08", "2027-01-15"]);
  });
  it("knows a real Friday", () => {
    expect(isFriday(F)).toBe(true);
    for (const x of ["2027-01-02", "2027-02-30", "x", ""]) expect(isFriday(x)).toBe(false);
  });
});

describe("a worker's request", () => {
  const base = { today: "2026-12-28", friday: F, registered: ["folder", "stall_seller"], state: "none" as const };
  it("only the jobs they registered for", () => {
    expect(allowedJobs(["courier", "folder", "folder", "owner"], ["folder", "stall_seller"])).toEqual(["folder"]);
    expect(checkMyRequest({ ...base, jobs: ["folder", "stall_seller"] })).toEqual({ ok: true, jobs: ["stall_seller", "folder"] });
    expect(checkMyRequest({ ...base, jobs: ["folder", "courier"] })).toMatchObject({ ok: false, status: 403 });
    expect(checkMyRequest({ ...base, registered: [], jobs: ["folder"] })).toMatchObject({ ok: false, status: 403 });
  });
  it("taking it back is an empty list, while it waits", () => {
    expect(checkMyRequest({ ...base, state: "waiting", jobs: [] })).toEqual({ ok: true, jobs: [] });
    expect(checkMyRequest({ ...base, state: "scheduled", jobs: [] })).toMatchObject({ ok: false, status: 409 });
    expect(checkMyRequest({ ...base, state: "declined", jobs: ["folder"] })).toMatchObject({ ok: false, status: 409 });
  });
  it("only the two coming Fridays", () => {
    for (const friday of ["2026-12-25", "2027-01-15", "2026-12-31"]) expect(checkMyRequest({ ...base, friday, jobs: ["folder"] })).toMatchObject({ ok: false, status: 400 });
  });
});

describe("accepted is what the schedule says", () => {
  it("the state follows the shifts, whatever is written on the request", () => {
    expect(fridayState(null, undefined)).toBe("none");
    expect(fridayState({ status: "cancelled" }, [])).toBe("none");
    expect(fridayState({ status: "open" }, [])).toBe("waiting");
    expect(fridayState({ status: "accepted" }, [])).toBe("waiting");
    expect(fridayState({ status: "declined" }, [])).toBe("declined");
    for (const status of ["open", "declined", "cancelled"] as const) expect(fridayState({ status }, [at("צפון")])).toBe("scheduled");
    expect(fridayState(null, [at("צפון")])).toBe("scheduled");
  });
  it("where and when, from the shifts of that Friday and the week's courier", () => {
    const m = placementsFrom(
      [
        shift("a", "fold", { start_time: "14:00:00", end_time: "16:00:00" }),
        shift("a", "stall", { stall_name: "צפון" }),
        shift("b", "stall", { work_date: "2026-12-31" }),
        shift("d", "courier"),
      ],
      "c",
      F,
    );
    expect(m.get("a")).toEqual([at("צפון"), { kind: "fold", label: "פירוק דוכנים", start: "14:00", end: "16:00" }]);
    expect(m.has("b")).toBe(false);
    expect(m.get("c")).toEqual([{ kind: "courier", label: "משלוחים", start: null, end: null }]);
    expect(placementsFrom([shift("d", "courier")], "d", F).get("d")).toHaveLength(1);
  });
  it("the same from the plan on screen", () => {
    const m = placementsFromPlan([
      { kind: "stall", label: "צפון", employeeId: "a", start: "09:00", end: "14:00" },
      { kind: "courier", label: "שליח", employeeId: "a", start: "", end: null },
      { kind: "fold", label: "פירוק", employeeId: null, start: null, end: null },
    ]);
    expect([...m.keys()]).toEqual(["a"]);
    expect(m.get("a")).toEqual([at("צפון"), { kind: "courier", label: "שליח", start: null, end: null }]);
  });
});

describe("the owner's list", () => {
  const req = (employee_id: string, work_types: string[], created_at: string, status: RequestRow["status"] = "open"): RequestRow => ({ employee_id, work_date: F, work_types, status, created_at });
  const emp = (id: string, work_types: string[], is_active = true) => ({ id, full_name: id.toUpperCase(), phone: "0501234567", work_types, is_active });
  const team = [emp("a", ["stall_seller", "folder"]), emp("b", ["stall_seller"]), emp("c", ["stall_seller"]), emp("d", ["courier"]), emp("x", ["folder"], false)];
  const rows = [
    req("a", ["stall_seller", "folder"], "3"),
    req("b", ["stall_seller"], "1"),
    req("c", ["stall_seller"], "2", "declined"),
    req("d", ["folder"], "0"), // no longer registered for it
    req("x", ["folder"], "0"), // not active
    req("gone", ["folder"], "0"),
  ];
  const askers = askersOf(rows, team, new Map([["b", [at("צפון")]]]));

  it("first come first, active, and only for jobs they still have", () => {
    expect(askers.map((a) => [a.id, a.declined])).toEqual([["b", false], ["c", true], ["a", false]]);
    expect(askersOf([req("b", ["stall_seller"], "1", "cancelled")], team, new Map())).toEqual([]);
  });
  it("by job: by when they asked, in the plan or not; told no is last", () => {
    expect(askersByJob(askers).map((g) => [g.job, g.people.map((p) => p.id)])).toEqual([
      ["stall_seller", ["b", "a", "c"]],
      ["folder", ["a"]],
    ]);
  });
  it("whoever asked comes first in the picker of that work, and nobody is lost or doubled", () => {
    const people = [{ id: "c" }, { id: "a" }, { id: "z" }, { id: "b" }];
    expect(askedFirst(people, "stall", askers)).toEqual({ asked: [{ id: "b" }, { id: "a" }], others: [{ id: "c" }, { id: "z" }] });
    expect(askedFirst(people, "fold", askers).asked).toEqual([{ id: "a" }]);
    expect(askedFirst(people, "courier", askers)).toEqual({ asked: [], others: people });
    expect(askedFirst([{ id: "z" }], "stall", askers)).toEqual({ asked: [], others: [{ id: "z" }] });
  });
  it("a job added later waits behind whoever asked for it before", () => {
    const row = (id: string, created_at: string, over: Partial<RequestRow> = {}): RequestRow => ({ employee_id: id, work_date: "2027-01-01", work_types: ["stall_seller"], status: "open", created_at, ...over });
    const first = row("x", "2026-12-27T08:00:00Z", { work_types: ["folder"] });
    const times = jobTimesFor(["stall_seller", "folder"], first, "2026-12-29T08:00:00Z");
    expect(times).toEqual({ stall_seller: "2026-12-29T08:00:00Z", folder: "2026-12-27T08:00:00Z" });
    // Taken back and asked again: a new place in the line.
    expect(jobTimesFor(["folder"], { ...first, status: "cancelled" }, "2026-12-30T08:00:00Z")).toEqual({ folder: "2026-12-30T08:00:00Z" });
    const team = ["x", "y"].map((id) => ({ id, full_name: id, phone: null, work_types: ["stall_seller", "folder"], is_active: true }));
    const list = askersOf([{ ...first, work_types: ["stall_seller", "folder"], job_times: times }, row("y", "2026-12-28T08:00:00Z")], team, new Map());
    expect(askedFirst([{ id: "x" }, { id: "y" }], "stall", list).asked.map((p) => p.id)).toEqual(["y", "x"]);
    expect(askersByJob(list).map((g) => g.people.map((p) => p.id))).toEqual([["y", "x"], ["x"]]);
  });
  it("the empty places they asked for", () => {
    const slots = [
      { key: "1", kind: "stall" as const, employeeId: "b" },
      { key: "2", kind: "stall" as const, employeeId: null },
      { key: "3", kind: "courier" as const, employeeId: null },
      { key: "4", kind: "fold" as const, employeeId: null },
    ];
    expect(placesFor(askers[2], slots).map((s) => s.key)).toEqual(["2", "4"]);
  });
});
