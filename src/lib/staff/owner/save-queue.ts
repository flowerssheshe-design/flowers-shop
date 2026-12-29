// Pure: saving on its own while the owner types ("ניהול השבוע", 2026-12-28).
// One request at a time; what changes meanwhile goes out in one next request
// with the latest state, because the state is read only when it is sent.

export type SaveStatus = "idle" | "waiting" | "saving" | "saved" | "error";

export type SaveQueue = {
  /** Something changed: send now (a tap), or after a short quiet moment (typing). */
  change: (now: boolean) => void;
  /** Send even if nothing looks changed (new pay for the same people). */
  force: () => void;
  /** Leaving a field: don't wait for the quiet moment. */
  flushTyped: () => void;
  /** Send whatever is waiting now. Also "try again" after a failure. */
  flush: () => void;
  /** Sends what is waiting; resolves when all is quiet: true = nothing is left unsaved. */
  finish: () => Promise<boolean>;
  /** While held nothing is sent (the latest data is still loading). */
  hold: (on: boolean) => void;
  /** Forget what is waiting: it belongs to data that is gone (another week). */
  cancel: () => void;
  running: () => boolean;
};

export function createSaveQueue<S, R>({
  read,
  send,
  onSaved,
  onStatus,
  onSettled,
  delay = 800,
}: {
  /**
   * The latest state to send; null = nothing to send. `must` = send even if it
   * looks the same (force). `afterFailure` = the last one failed and may have
   * been saved in part, so what is saved has to be read again first.
   */
  read: (must: boolean, afterFailure: boolean) => S | null;
  send: (state: S) => Promise<R>;
  onSaved: (result: R, sent: S) => void;
  onStatus: (status: SaveStatus, error: string | null) => void;
  /** Quiet again after at least one save went through. */
  onSettled: () => void;
  delay?: number;
}): SaveQueue {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let held = false;
  /** A change that was not sent yet. */
  let wanted = false;
  /** …and its time has come. */
  let due = false;
  /** Asked for by force, until it went through. */
  let must = false;
  let failed = false;
  /** The request on its way was cancelled: how it ends doesn't matter. */
  let cancelled = false;
  let savedAny = false;
  let waiters: ((ok: boolean) => void)[] = [];

  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const settle = () => {
    if (savedAny) {
      savedAny = false;
      onSettled();
    }
    const list = waiters;
    waiters = [];
    list.forEach((w) => w(!failed));
  };

  async function run() {
    if (running || held || !due) return;
    stopTimer();
    wanted = false;
    due = false;
    const state = read(must, failed);
    if (state === null) {
      failed = false;
      must = false;
      onStatus("idle", null);
      settle();
      return;
    }
    running = true;
    const sentMust = must;
    must = false;
    onStatus("saving", null);
    let error: string | null = null;
    try {
      const result = await send(state);
      failed = false;
      savedAny = true;
      onSaved(result, state);
    } catch (e) {
      if (!cancelled) {
        error = e instanceof Error ? e.message : String(e);
        failed = true;
        wanted = true;
        must ||= sentMust;
      }
    }
    running = false;
    const gone = cancelled;
    cancelled = false;
    if (due) return void run();
    if (error !== null) {
      onStatus("error", error);
      settle();
    } else if (wanted) onStatus("waiting", null);
    else {
      onStatus(gone ? "idle" : "saved", null);
      settle();
    }
  }

  const flush = () => {
    if (!wanted) return;
    stopTimer();
    due = true;
    void run();
  };

  return {
    change(now) {
      wanted = true;
      stopTimer();
      if (now) return flush();
      timer = setTimeout(flush, delay);
      if (!running) onStatus("waiting", null);
    },
    force() {
      must = true;
      wanted = true;
      flush();
    },
    flushTyped() {
      if (timer) flush();
    },
    flush,
    finish() {
      if (!wanted && !running) return Promise.resolve(true);
      return new Promise((done) => {
        waiters.push(done);
        flush();
      });
    },
    hold(on) {
      held = on;
      if (!on) void run();
    },
    cancel() {
      stopTimer();
      wanted = false;
      due = false;
      must = false;
      failed = false;
      cancelled = running;
      if (running) return;
      onStatus("idle", null);
      settle();
    },
    running: () => running,
  };
}
