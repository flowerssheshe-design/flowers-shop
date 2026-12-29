import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendPushToEmployees } from "@/lib/staff/marketing/push";
import { runClosingReminders } from "./closing-reminder-server";
import { createFakeAdmin } from "@/test/fake-admin";

vi.mock("@/lib/staff/marketing/push", () => ({ sendPushToEmployees: vi.fn().mockResolvedValue(1), pushConfigured: () => true }));

const FRI = "2027-01-01";
const at = (utc: string) => new Date(`${FRI}T${utc}:00Z`); // Israel = UTC+2
const tables = () => ({
  stalls: [
    { id: "a", name: "דוכן פינתי", is_active: true, is_open: true, opened_at: `${FRI}T07:00:00Z` },
    { id: "b", name: "דוכן שני", is_active: true, is_open: false, opened_at: null },
  ],
  stall_day_plan: [
    { work_date: FRI, stall_id: "a", cash_float: 200 },
    { work_date: FRI, stall_id: "b", cash_float: null },
  ],
  shifts: [{ work_date: FRI, stall_id: "a", employee_id: "seller", shift_type: "stall", end_time: "14:00:00" }],
  employees: [
    { id: "seller", role: "worker", roles: [], work_types: ["stall_seller"], is_active: true },
    { id: "ops", role: "ops_manager", roles: ["ops_manager"], work_types: [], is_active: true },
  ],
  system_settings: [],
});
const sentTo = () => vi.mocked(sendPushToEmployees).mock.calls.map((c) => c[1]);

describe("runClosingReminders", () => {
  beforeEach(() => {
    vi.mocked(sendPushToEmployees).mockClear();
  });

  it("tells the sellers at closing time, the ops manager too a quarter of an hour later, each once", async () => {
    const db = createFakeAdmin(tables());
    const run = (t: string) => runClosingReminders(db as never, at(t));
    expect(await run("11:55")).toEqual({ stalls: 0 });
    expect(await run("12:00")).toEqual({ stalls: 1 });
    expect(await run("12:05")).toEqual({ stalls: 0 });
    expect(sentTo()).toEqual([["seller"]]);
    expect(await run("12:15")).toEqual({ stalls: 1 });
    expect(await run("12:20")).toEqual({ stalls: 0 });
    expect(sentTo()).toEqual([["seller"], ["seller"], ["ops"]]);
    expect(db.tables.stalls[0].is_open).toBe(true);
  });

  it("a closed stall and other days: nothing", async () => {
    const t = tables();
    t.stalls[0].is_open = false;
    expect(await runClosingReminders(createFakeAdmin(t) as never, at("12:00"))).toEqual({ stalls: 0 });
    expect(await runClosingReminders(createFakeAdmin(tables()) as never, new Date("2026-12-31T12:00:00Z"))).toEqual({ stalls: 0 });
    expect(sendPushToEmployees).not.toHaveBeenCalled();
  });
});
