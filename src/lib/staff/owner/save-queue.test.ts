import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaveQueue } from "./save-queue";

function setup() {
  let state = "";
  let last = "";
  const calls: { state: string; ok: () => void; fail: () => void }[] = [];
  const statuses: string[] = [];
  const settled = vi.fn();
  const q = createSaveQueue<string, string>({
    read: (must, afterFailure) => (must || afterFailure || state !== last ? state : null),
    send: (s) => new Promise((res, rej) => calls.push({ state: s, ok: () => res(s), fail: () => rej(new Error("לא")) })),
    onSaved: (r) => {
      last = r;
    },
    onStatus: (s) => statuses.push(s),
    onSettled: settled,
  });
  const type = (s: string, now = false) => {
    state = s;
    q.change(now);
  };
  return { q, calls, statuses, settled, type };
}
const tick = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("save queue", () => {
  it("sends typing once, 800ms after the last key; a tap at once", async () => {
    const t = setup();
    t.type("1");
    await vi.advanceTimersByTimeAsync(500);
    t.type("15");
    await vi.advanceTimersByTimeAsync(799);
    expect(t.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.calls.map((c) => c.state)).toEqual(["15"]);
    const u = setup();
    u.type("a", true);
    expect(u.calls).toHaveLength(1);
  });

  it("never runs two at once, and sends the latest state in one next request", async () => {
    const t = setup();
    t.type("a", true);
    t.type("b", true);
    t.type("c", true);
    expect(t.calls).toHaveLength(1);
    t.calls[0].ok();
    await tick();
    expect(t.calls.map((c) => c.state)).toEqual(["a", "c"]);
    expect(t.settled).not.toHaveBeenCalled();
    t.calls[1].ok();
    await tick();
    expect(t.settled).toHaveBeenCalledTimes(1);
    expect(t.statuses.at(-1)).toBe("saved");
  });

  it("keeps a failed change for another try, even when it looks unchanged by then", async () => {
    const t = setup();
    t.type("a", true);
    t.calls[0].fail();
    await tick();
    expect(t.statuses.at(-1)).toBe("error");
    t.type("", true);
    expect(t.calls[1].state).toBe("");
    t.calls[1].fail();
    await tick();
    t.q.flush();
    expect(t.calls).toHaveLength(3);
  });

  it("sends nothing when the change was put back, and nothing on its own", async () => {
    const t = setup();
    t.q.flush();
    t.type("a");
    t.type("");
    await vi.advanceTimersByTimeAsync(800);
    expect(t.calls).toHaveLength(0);
    expect(t.statuses.at(-1)).toBe("idle");
  });

  it("finish sends what is waiting and says how it ended", async () => {
    const t = setup();
    expect(await t.q.finish()).toBe(true);
    t.type("a");
    const ok = t.q.finish();
    t.calls[0].ok();
    expect(await ok).toBe(true);
    t.type("b");
    const bad = t.q.finish();
    t.calls[1].fail();
    expect(await bad).toBe(false);
  });

  it("waits while held", () => {
    const t = setup();
    t.q.hold(true);
    t.type("a", true);
    expect(t.calls).toHaveLength(0);
    t.q.hold(false);
    expect(t.calls).toHaveLength(1);
  });

  it("force is asked for again after a failure, and an ordinary retry says the last one failed", async () => {
    const seen: [boolean, boolean][] = [];
    const ends: ((ok: boolean) => void)[] = [];
    const q = createSaveQueue<string, string>({
      read: (must, afterFailure) => (seen.push([must, afterFailure]), "x"),
      send: () => new Promise((res, rej) => ends.push((ok) => (ok ? res("x") : rej(new Error("לא"))))),
      onSaved: () => {},
      onStatus: () => {},
      onSettled: () => {},
    });
    q.force();
    ends[0](false);
    await tick();
    q.flush();
    ends[1](true);
    await tick();
    q.change(true);
    ends[2](false);
    await tick();
    q.flush();
    expect(seen).toEqual([[true, false], [true, true], [false, false], [false, true]]);
  });

  it("cancel forgets what waits, and a failure of what was on its way", async () => {
    const t = setup();
    t.type("a");
    t.q.cancel();
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.calls).toHaveLength(0);
    t.type("b", true);
    t.type("c");
    t.q.cancel();
    t.calls[0].fail();
    await tick();
    t.q.flush();
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.calls).toHaveLength(1);
    expect(t.statuses.at(-1)).toBe("idle");
    expect(await t.q.finish()).toBe(true);
  });
});
