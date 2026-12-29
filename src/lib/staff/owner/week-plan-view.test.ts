import { describe, expect, it } from "vitest";
import type { WeekPlan, WeekPlanPerson, WeekPlanSave, WeekPlanSlot } from "./week-plan-types";
import {
  afterSave,
  cleanAmount,
  costSlices,
  createWeekSender,
  editsBack,
  editsLeft,
  hoursBetween,
  isOtherWeek,
  pickPerson,
  rebaseEdits,
  rememberGood,
  shortNames,
  toSave,
  viewPlan,
  weekPlanTotal,
  type PlanEdits,
} from "./week-plan-view";

const person = (id: string, over: Partial<WeekPlanPerson> = {}): WeekPlanPerson => ({
  id,
  name: id,
  kinds: ["stall"],
  seller: null,
  courier: null,
  supply: null,
  fold: null,
  ...over,
});

const slot = (key: string, over: Partial<WeekPlanSlot> = {}): WeekPlanSlot => ({
  key,
  kind: key.startsWith("stall") ? "stall" : (key as WeekPlanSlot["kind"]),
  label: key,
  stallId: key.startsWith("stall") ? key.split(":")[1] : null,
  employeeId: null,
  start: null,
  end: null,
  amount: 0,
  ...over,
});

const plan = (over: Partial<WeekPlan> = {}): WeekPlan => ({
  weekStart: "2026-12-27",
  weekEnd: "2027-01-02",
  friday: "2027-01-01",
  isCurrentWeek: true,
  closed: false,
  slots: [slot("courier"), slot("supply"), slot("fold"), slot("stall:a:0"), slot("stall:b:0")],
  people: [
    person("dana", { seller: { type: "hourly", rate: 35 } }),
    person("gil", { seller: { type: "per_shift", rate: 200 } }),
    person("noa"),
    person("avi", { kinds: ["supply", "fold"], supply: { type: "per_shift", rate: 100 }, fold: { type: "hourly", rate: 40 } }),
    person("roi", { kinds: ["fold"] }),
    person("shai", { kinds: ["courier", "stall"], courier: 150 }),
  ],
  fixed: [],
  elsewhere: 0,
  ...over,
});

const at = (p: WeekPlan, e: PlanEdits, key: string) => viewPlan(p, e, false).slots.find((s) => s.slot.key === key)!;
const choose = (p: WeekPlan, e: PlanEdits, key: string, id: string | null) => pickPerson(p, e, p.slots.find((s) => s.key === key)!, id);

describe("amounts", () => {
  it("computes hours × rate to 2 decimals, and one amount per shift", () => {
    const p = plan();
    let e = choose(p, {}, "stall:a:0", "dana");
    e = { ...e, "stall:a:0": { ...e["stall:a:0"], start: "09:00", end: "13:20" } };
    expect(at(p, e, "stall:a:0").amount).toBe(151.67);
    e = choose(p, e, "stall:a:0", "gil");
    expect(at(p, e, "stall:a:0").amount).toBe(200);
  });

  it("types an amount for a seller without pay, and drops it with the person", () => {
    const p = plan();
    let e = choose(p, {}, "stall:a:0", "noa");
    e = { ...e, "stall:a:0": { ...e["stall:a:0"], amount: "180" } };
    expect(at(p, e, "stall:a:0").amount).toBe(180);
    e = choose(p, e, "stall:a:0", "shai");
    expect(at(p, e, "stall:a:0").amount).toBe(0);
  });

  it("starts the courier from their own pay, and keeps what was saved", () => {
    const p = plan();
    expect(at(p, choose(p, {}, "courier", "shai"), "courier").amount).toBe(150);
    const saved = plan({ slots: [slot("courier", { employeeId: "shai", amount: 120 })] });
    expect(at(saved, {}, "courier").amount).toBe(120);
  });

  it("cleans typed amounts", () => {
    expect(cleanAmount("12,345")).toBe("12.34");
    expect(cleanAmount("₪1a5.")).toBe("15.");
    expect(cleanAmount("-20")).toBe("20");
  });
});

describe("folding", () => {
  it("follows the pickup person until set apart", () => {
    const p = plan();
    let e = choose(p, {}, "supply", "avi");
    expect(at(p, e, "fold").employeeId).toBe("avi");
    e = choose(p, e, "fold", "roi");
    e = choose(p, e, "supply", null);
    expect(at(p, e, "fold").employeeId).toBe("roi");
  });
});

describe("problems", () => {
  const saved = plan({ slots: [slot("stall:a:0", { employeeId: "dana", start: "09:00", end: "14:00", amount: 175 }), slot("stall:b:0")] });

  it("one person at two stalls at once, but not one after the other", () => {
    let e = choose(saved, {}, "stall:b:0", "dana");
    expect(viewPlan(saved, e, false).problem).not.toBeNull();
    expect(at(saved, e, "stall:a:0").overlapWith).toBe("stall:b:0");
    e = { ...e, "stall:b:0": { ...e["stall:b:0"], start: "14:00", end: "16:00" } };
    expect(viewPlan(saved, e, false).problem).toBeNull();
  });

  it("an end that is not after the start, and a missing hour", () => {
    expect(viewPlan(saved, { "stall:a:0": { end: "08:00" } }, false).problem).not.toBeNull();
    expect(viewPlan(saved, { "stall:a:0": { start: "" } }, false).problem).not.toBeNull();
    expect(hoursBetween("09:00", "09:00")).toBeNull();
  });

  it("notices pay that changed since the last save", () => {
    expect(viewPlan(saved, {}, false).outdated).toBe(false);
    expect(viewPlan({ ...saved, slots: [{ ...saved.slots[0], amount: 100 }] }, {}, false).outdated).toBe(true);
  });
});

describe("saving", () => {
  const saved = plan({
    slots: [
      slot("stall:a:0", { employeeId: "dana", start: "09:00", end: "14:00", amount: 175 }),
      slot("stall:b:0", { start: "09:00", end: "14:00" }),
      slot("courier", { employeeId: "shai", amount: 120 }),
    ],
  });
  const row = (s: ReturnType<typeof toSave>, key: string) => s!.slots.find((x) => x.key === key);

  it("sends nothing when nothing changed, or it was put back", () => {
    expect(toSave(saved, {}, {})).toBeNull();
    expect(toSave(saved, {}, {}, true)).not.toBeNull();
    const e = choose(saved, choose(saved, {}, "stall:a:0", "gil"), "stall:a:0", "dana");
    expect(toSave(saved, e, {})).toBeNull();
  });

  it("sends only what changed, with what was there before; amounts only where typed", () => {
    expect(toSave(saved, choose(saved, {}, "stall:b:0", "gil"), {})).toEqual({
      week: "2026-12-27",
      slots: [{ key: "stall:b:0", employeeId: "gil", start: "09:00", end: "14:00", amount: null, base: { employeeId: null, start: null, end: null, amount: null }, placeEmpty: true }],
    });
    expect(toSave(saved, { courier: { amount: "90" } }, {})!.slots).toEqual([
      { key: "courier", employeeId: "shai", start: null, end: null, amount: 90, base: { employeeId: "shai", start: null, end: null, amount: 120 } },
    ]);
  });

  it("sends the last good values of a wrong row, with the other rows' new ones", () => {
    let e: PlanEdits = { "stall:a:0": { end: "13:00" } };
    const good = rememberGood(viewPlan(saved, e, false), {});
    e = { "stall:a:0": { end: "08:00" }, courier: { amount: "90" } };
    const s = toSave(saved, e, good);
    expect(row(s, "stall:a:0")?.end).toBe("13:00");
    expect(row(s, "courier")?.amount).toBe(90);
  });

  it("never sends a clash, also not against a wrong row's good values", () => {
    const e = choose(saved, { "stall:a:0": { end: "08:00" }, courier: { amount: "90" } }, "stall:b:0", "dana");
    const s = toSave(saved, e, {});
    expect(editsLeft(saved, e, e)["stall:b:0"]).toEqual({ employeeId: "dana" });
    expect(row(s, "stall:b:0")).toBeUndefined();
    expect(row(s, "courier")?.amount).toBe(90);
  });

  it("keeps what was typed since, wrong rows and half-typed amounts", () => {
    const sent: PlanEdits = { "stall:a:0": { end: "08:00" }, "stall:b:0": { employeeId: "gil" }, courier: { amount: "120." } };
    const now: PlanEdits = { ...sent, "stall:b:0": { employeeId: "noa" } };
    expect(editsLeft(saved, now, sent)).toEqual(now);
    const fresh = { ...saved, slots: saved.slots.map((x) => (x.key === "stall:b:0" ? { ...x, employeeId: "gil", amount: 200 } : x)) };
    expect(editsLeft(fresh, sent, sent)).toEqual({ "stall:a:0": { end: "08:00" }, courier: { amount: "120." } });
    expect(editsLeft(fresh, sent, sent, true)).toEqual({ "stall:a:0": { end: "08:00" } });
  });

  it("undo brings back who, hours and the typed amount", () => {
    const before = viewPlan(saved, {}, false);
    const back = editsBack(before, ["courier", "stall:a:0"]);
    expect(back).toMatchObject({
      "stall:a:0": { employeeId: "dana", start: "09:00", end: "14:00", keep: { employeeId: "dana", start: "09:00", end: "14:00", amount: 175 } },
      courier: { employeeId: "shai", amount: "120" },
    });
    // The row is gone: it comes back under its key, instead of the empty place.
    const gone = plan({ slots: [slot("stall:a:9"), slot("stall:b:0")] });
    expect(viewPlan(gone, { "stall:a:0": back["stall:a:0"] }, false).slots.map((s) => s.slot.key)).toEqual(["stall:b:0", "stall:a:0"]);
    expect(toSave(gone, { "stall:a:0": back["stall:a:0"] }, {})!.slots[0]).toMatchObject({ key: "stall:a:0", employeeId: "dana", base: { employeeId: null } });
  });
});

describe("missing sellers", () => {
  it("marks a stall with nobody, not an extra seller's empty place", () => {
    const p = plan({ slots: [slot("stall:a:0", { employeeId: "dana" }), slot("stall:a:1"), slot("stall:b:0"), slot("courier")] });
    expect(viewPlan(p, {}, false).slots.map((s) => s.missing)).toEqual([false, false, true, false]);
  });
});

describe("ring", () => {
  it("adds up per person with fixed pay, and groups the small ones with the rest", () => {
    const p = plan({
      slots: ["a", "b", "c", "d", "e", "f"].map((x, i) => slot(`stall:${x}:0`, { employeeId: x, amount: 60 - i * 10 })),
      people: [],
      fixed: [{ id: "a", name: "a", label: "", amount: 100 }],
      elsewhere: 5,
    });
    const rows = costSlices(p, viewPlan(p, {}, true));
    expect(rows.map((r) => r.amount)).toEqual([160, 50, 40, 30, 35]);
    expect(rows[4].key).toBe("others");
  });

  it("never has more than 5 lines, also with five people and money of someone not on Friday", () => {
    const five = ["a", "b", "c", "d", "e"].map((x, i) => slot(`stall:${x}:0`, { employeeId: x, amount: 60 - i * 10 }));
    const rows = (elsewhere: number) => {
      const p = plan({ slots: five, people: [], elsewhere });
      return costSlices(p, viewPlan(p, {}, true));
    };
    expect(rows(0).map((r) => r.key)).toEqual(["a", "b", "c", "d", "e"]);
    expect(rows(5).map((r) => r.amount)).toEqual([60, 50, 40, 30, 25]);
  });
});

describe("short names", () => {
  it("uses the first name, and the full one when two people share it", () => {
    const names = shortNames([
      { id: "1", name: "נועה לוי" },
      { id: "2", name: "דן כהן" },
      { id: "3", name: "דן לוי" },
    ]);
    expect([...names.values()]).toEqual(["נועה", "דן כהן", "דן לוי"]);
  });
});

describe("amounts that were saved stay", () => {
  const saved = plan({ slots: [slot("stall:a:0", { employeeId: "dana", start: "09:00", end: "14:00", amount: 100 }), slot("stall:b:0")] });
  it("an unchanged row shows its saved amount; a changed one the new", () => {
    expect(at(saved, {}, "stall:a:0")).toMatchObject({ amount: 100, outdated: true });
    expect(at(saved, { "stall:a:0": { end: "13:00" } }, "stall:a:0")).toMatchObject({ amount: 140, outdated: false });
    expect(toSave(saved, {}, {}, true)).toEqual({ week: saved.weekStart, slots: [], reprice: true });
  });
  it("undo of new hours sends the old amount", () => {
    const back = editsBack(viewPlan(saved, {}, false), ["stall:a:0"]);
    const later = plan({ slots: [{ ...saved.slots[0], end: "13:00", amount: 140 }, slot("stall:b:0")] });
    expect(toSave(later, back, {})!.slots[0]).toMatchObject({ end: "14:00", amount: 100, restore: true });
    // Another person after that: the kept amount is not theirs.
    expect(at(later, choose(later, back, "stall:a:0", "gil"), "stall:a:0").amount).toBe(200);
  });
  it("takes off money without a slot only for people who still have it", () => {
    const p = plan({ elsewhere: 70, elsewherePeople: [{ id: "m", name: "m", amount: 70 }] });
    expect(toSave(p, {}, {}, false, ["m", "q"])).toEqual({ week: p.weekStart, slots: [], removeElsewhere: ["m"] });
    expect(toSave(p, {}, {}, false, ["q"])).toBeNull();
  });
});

describe("total", () => {
  it("has everything but what is marked ✗, and the ring sums to it", () => {
    const p = plan({
      slots: [slot("stall:a:0", { employeeId: "gil", start: "09:00", end: "14:00", amount: 200 }), slot("courier", { employeeId: "shai", amount: 120 })],
      fixed: [{ id: "m", name: "m", label: "", amount: 50 }],
      elsewhere: 30,
      unsplit: 400,
      skipped: ["shai"],
    });
    expect(weekPlanTotal(p)).toBe(680);
    expect(costSlices(p, viewPlan(p, {}, false)).reduce((a, x) => a + x.amount, 0)).toBe(680);
  });
});

describe("a plan that was read again", () => {
  const a = (over: Partial<WeekPlanSlot> = {}) => slot("stall:a:0", { employeeId: "dana", start: "09:00", end: "14:00", amount: 175, ...over });
  const old = plan({ slots: [a(), slot("stall:b:0"), slot("courier", { employeeId: "shai", amount: 120 })] });
  const edits: PlanEdits = { "stall:a:0": { end: "12:00" }, courier: { amount: "90" } };

  it("keeps edits of rows nobody else changed, and names the others", () => {
    const fresh = plan({ slots: [a({ employeeId: "gil", amount: 200 }), slot("stall:b:0"), old.slots[2]] });
    expect(rebaseEdits(old, fresh, edits)).toEqual({ edits: { courier: { amount: "90" } }, lost: ["stall:a:0"] });
    expect(rebaseEdits(old, old, edits)).toEqual({ edits, lost: [] });
  });
  it("an empty place someone else filled under another key", () => {
    const fresh = plan({ slots: [a(), slot("stall:b:7", { employeeId: "noa", start: "09:00", end: "14:00" }), old.slots[2]] });
    expect(rebaseEdits(old, fresh, { "stall:b:0": { employeeId: "gil" } })).toEqual({ edits: {}, lost: ["stall:b:0"] });
  });
  it("another week: nothing goes along", () => {
    const next = plan({ weekStart: "2027-01-03" });
    expect(isOtherWeek(old, next)).toBe(true);
    expect(isOtherWeek(null, next)).toBe(false);
    expect(isOtherWeek(old, old)).toBe(false);
    expect(rebaseEdits(old, next, edits)).toEqual({ edits: {}, lost: [] });
  });
});

describe("sending", () => {
  const a = (over: Partial<WeekPlanSlot> = {}) => slot("stall:a:0", { employeeId: "dana", start: "09:00", end: "14:00", amount: 175, ...over });
  const old = plan({ slots: [a(), slot("courier", { employeeId: "shai", amount: 120 })] });
  const edits: PlanEdits = { "stall:a:0": { end: "12:00" }, courier: { amount: "90" } };
  const input = { plan: old, edits, good: {}, reprice: false, afterFailure: false };

  it("409 with a plan: shows it, drops only the refused row, and says why", async () => {
    const fresh = plan({ slots: [a({ employeeId: "gil", amount: 200 }), slot("courier", { employeeId: "shai", amount: 90 })] });
    const send = createWeekSender({
      get: async () => old,
      put: async () => ({ status: 409, body: { error: "השתנה", plan: fresh, rejected: [{ key: "stall:a:0", error: "השתנה" }] } }),
      failText: "לא",
    });
    const got = await send(input);
    expect(got).toMatchObject({ plan: fresh, refused: ["stall:a:0"], notice: "השתנה" });
    expect(afterSave(old, got, { ...edits, "stall:a:0": { end: "11:00" } })).toEqual({});
  });

  it("after a failure it reads the week again and doesn't repeat the old request", async () => {
    const puts: WeekPlanSave[] = [];
    let fail = true;
    const now = plan({ slots: [a({ employeeId: "gil", amount: 200 }), slot("courier", { employeeId: "shai", amount: 120 })] });
    const send = createWeekSender({
      get: async () => now,
      put: async (b) => {
        puts.push(b);
        return fail ? { status: 500, body: { error: "נפל" } } : { status: 200, body: now };
      },
      failText: "לא",
    });
    await expect(send(input)).rejects.toThrow("נפל");
    fail = false;
    const got = await send({ ...input, afterFailure: true });
    expect(puts[0].slots.map((x) => x.key)).toEqual(["stall:a:0", "courier"]);
    expect(puts[1].slots.map((x) => x.key)).toEqual(["courier"]);
    expect(got.refused).toEqual(["stall:a:0"]);
    expect(got.notice).toContain("stall:a:0");
  });

  it("a save of ours that stopped midway is not someone else's change", async () => {
    let now = old;
    const puts: WeekPlanSave[] = [];
    const send = createWeekSender({
      get: async () => now,
      put: async (b) => {
        puts.push(b);
        now = plan({ slots: [a({ end: "12:00", amount: 0 }), slot("courier", { employeeId: "shai", amount: 120 })] });
        return puts.length === 1 ? { status: 500, body: null } : { status: 200, body: now };
      },
      failText: "לא",
    });
    await expect(send(input)).rejects.toThrow("לא");
    // Typed on since then.
    const got = await send({ ...input, edits: { "stall:a:0": { end: "11:00" }, courier: { amount: "90" } }, afterFailure: true });
    expect(got.refused).toEqual([]);
    expect(puts[1].slots.map((x) => [x.key, x.end, x.amount])).toEqual([["stall:a:0", "11:00", null], ["courier", null, 90]]);
  });
});
