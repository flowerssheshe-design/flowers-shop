import { describe, expect, it } from "vitest";
import { approveApplication, declineApplication, viewApplications, type ApplicationRow, type DecideIo } from "./applications";

type Emp = { id: string; full_name: string; phone: string | null; pin_hash: string; role: string; roles: string[]; work_types: string[]; is_active: boolean; deleted?: boolean };

/** The two tables, with the database's own rules: one id, one phone. */
function world(apps: Partial<ApplicationRow>[], emps: Partial<Emp>[] = []) {
  const applications = apps.map((a) => ({ id: "a1", full_name: "נועה", phone: "0501234567", work_types: ["folder"], status: "new", pin_hash: "H", employee_id: null as string | null, ...a }));
  const employees: Emp[] = emps.map((e) => ({ id: "e1", full_name: "דנה", phone: "0501234567", pin_hash: "OLD", role: "worker", roles: [], work_types: ["stall_seller"], is_active: true, ...e }));
  const log: string[] = [];
  let failApproved = 0;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const io: DecideIo = {
    application: async (id) => (await tick(), structuredClone(applications.find((a) => a.id === id) ?? null)) as ApplicationRow | null,
    employeeById: async (id) => {
      await tick();
      const e = employees.find((x) => x.id === id);
      return e ? { deleted: e.deleted === true } : null;
    },
    employeeByPhone: async (phone) => (await tick(), structuredClone(employees.find((e) => e.phone === phone) ?? null)),
    createWorker: async (row) => {
      await tick();
      if (employees.some((e) => e.id === row.id || e.phone === row.phone)) return false;
      employees.push({ ...row, role: "worker", roles: [], is_active: true });
      return true;
    },
    setJobs: async (id, work_types) => void Object.assign(employees.find((e) => e.id === id)!, { work_types, is_active: true }),
    givePay: async (id) => void log.push(`pay ${id}`),
    approved: async (id, employeeId) => {
      if (failApproved-- > 0) throw new Error("down");
      Object.assign(applications.find((a) => a.id === id)!, { status: "approved", employee_id: employeeId, pin_hash: null });
    },
    declined: async (id) => {
      const a = applications.find((x) => x.id === id && x.status === "new");
      if (a) Object.assign(a, { status: "declined", pin_hash: null });
      return Boolean(a);
    },
  };
  return { applications, employees, io, log, failOnce: () => (failApproved = 1) };
}

describe("approving a sign-up", () => {
  it("makes a plain worker with the jobs asked for and the code they chose, then clears the hash", async () => {
    const w = world([{}]);
    expect(await approveApplication(w.io, "a1")).toEqual({ ok: true, result: "created" });
    expect(w.employees).toEqual([{ id: "a1", full_name: "נועה", phone: "0501234567", pin_hash: "H", role: "worker", roles: [], work_types: ["folder"], is_active: true }]);
    expect(w.applications[0]).toMatchObject({ status: "approved", employee_id: "a1", pin_hash: null });
    expect(w.log).toEqual(["pay a1"]);
  });
  it("the owner may change the jobs first; a role or no job is refused", async () => {
    const w = world([{}]);
    expect(await approveApplication(w.io, "a1", ["owner"])).toMatchObject({ ok: false, status: 400 });
    expect(await approveApplication(w.io, "a1", [])).toMatchObject({ ok: false, status: 400 });
    await approveApplication(w.io, "a1", ["courier", "owner", "stall_seller"]);
    expect(w.employees[0]).toMatchObject({ role: "worker", work_types: ["stall_seller", "courier"] });
  });
  it("two taps at once, and a later one, make one worker", async () => {
    const w = world([{}]);
    const both = await Promise.all([approveApplication(w.io, "a1"), approveApplication(w.io, "a1")]);
    expect(both.every((r) => r.ok)).toBe(true);
    expect(await approveApplication(w.io, "a1")).toEqual({ ok: true, result: "already" });
    expect(w.employees).toHaveLength(1);
  });
  it("a failure in the middle is finished by the next tap", async () => {
    const w = world([{}]);
    w.failOnce();
    await expect(approveApplication(w.io, "a1")).rejects.toThrow("down");
    expect(w.applications[0].status).toBe("new");
    expect(await approveApplication(w.io, "a1")).toEqual({ ok: true, result: "created" });
    expect(w.employees).toHaveLength(1);
    expect(w.applications[0].pin_hash).toBeNull();
  });
  it("a phone of someone in the team: only the jobs are added, never the code, name or role", async () => {
    const w = world([{}], [{ role: "ops_manager", roles: ["ops_manager"] }]);
    expect(await approveApplication(w.io, "a1")).toEqual({ ok: true, result: "added" });
    expect(w.employees).toEqual([expect.objectContaining({ id: "e1", full_name: "דנה", pin_hash: "OLD", role: "ops_manager", work_types: ["stall_seller", "folder"] })]);
    expect(w.applications[0]).toMatchObject({ status: "approved", employee_id: "e1", pin_hash: null });
  });
  it("an inactive worker comes back with the old code; an inactive manager doesn't", async () => {
    const w = world([{}], [{ is_active: false }]);
    expect(await approveApplication(w.io, "a1")).toEqual({ ok: true, result: "back" });
    expect(w.employees[0]).toMatchObject({ is_active: true, pin_hash: "OLD" });
    const m = world([{}], [{ is_active: false, roles: ["customer_manager"] }]);
    expect(await approveApplication(m.io, "a1")).toMatchObject({ ok: false, status: 409 });
    expect(m.employees[0].is_active).toBe(false);
    expect(m.applications[0].status).toBe("new");
  });
  it("one that was declined, deleted or never was", async () => {
    expect(await approveApplication(world([{ status: "declined" }]).io, "a1")).toMatchObject({ ok: false, status: 409 });
    expect(await approveApplication(world([{}], [{ id: "a1", phone: null, deleted: true }]).io, "a1")).toMatchObject({ ok: false, status: 409 });
    expect(await approveApplication(world([]).io, "a1")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("declining a sign-up", () => {
  it("clears the hash; a second tap is fine; an approved one stays", async () => {
    const w = world([{}]);
    expect(await declineApplication(w.io, "a1")).toEqual({ ok: true });
    expect(w.applications[0]).toMatchObject({ status: "declined", pin_hash: null });
    expect(await declineApplication(w.io, "a1")).toEqual({ ok: true });
    expect(await declineApplication(world([{ status: "approved" }]).io, "a1")).toMatchObject({ ok: false, status: 409 });
    expect(await declineApplication(world([]).io, "a1")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("what the owner sees", () => {
  it("never the hash, and who already has the phone", () => {
    const w = world([{}, { id: "a2", phone: "0520000000" }], [{ is_active: false, roles: ["ops_manager"], role: "ops_manager" }]);
    const view = viewApplications(w.applications, w.employees);
    expect(JSON.stringify(view)).not.toContain("pin");
    expect(view[0].known).toEqual({ name: "דנה", active: false, blocked: true });
    expect(view[1].known).toBeNull();
  });
});
