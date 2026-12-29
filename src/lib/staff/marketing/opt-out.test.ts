import { beforeEach, describe, expect, it, vi } from "vitest";
import { optOutPhone, optedOutPhones, updateProfile, consentFields } from "./opt-out";

type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
let missingColumns = false;

/** A tiny in-memory stand-in for the few query shapes opt-out.ts uses. */
function admin() {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let action: { kind: "select" } | { kind: "update"; values: Row } | { kind: "delete" } = { kind: "select" };
      const run = () => {
        const rows = db[table];
        if (!rows) return { data: null, error: { code: "42P01", message: `relation ${table} does not exist` } };
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (action.kind === "update") {
          if (missingColumns && "marketing_consent_at" in action.values) {
            return { data: null, error: { code: "PGRST204", message: "Could not find the column" } };
          }
          for (const r of hit) Object.assign(r, action.values);
        }
        if (action.kind === "delete") db[table] = rows.filter((r) => !hit.includes(r));
        return { data: hit, error: null };
      };
      const q = {
        select: () => q,
        update: (values: Row) => ((action = { kind: "update", values }), q),
        delete: () => ((action = { kind: "delete" }), q),
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
        not: (k: string) => (filters.push((r) => r[k] != null), q),
        order: () => q,
        limit: () => q,
        range: () => q,
        then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
      };
      return q;
    },
  } as never;
}

beforeEach(() => {
  missingColumns = false;
  db = {
    profiles: [
      { id: "a", phone: "050-123 4567", notification_opt_in: true, marketing_consent_at: "2027-01-01" },
      { id: "b", phone: "+972501234567", notification_opt_in: true },
      { id: "c", phone: "0529999999", notification_opt_in: true },
      { id: "d", phone: "0538888888", notification_opt_in: false },
    ],
    push_subscriptions: [{ id: "1", user_id: "a" }, { id: "2", user_id: "c" }, { id: "3", user_id: null }],
    whatsapp_messages: [
      { phone: "972541111111", direction: "in", body: "הסר" },
      { phone: "972542222222", direction: "in", body: "מתי מגיע הזר?" },
    ],
  };
});

describe("optOutPhone", () => {
  it('"הסר" stops every account with that phone, and its devices', async () => {
    expect(await optOutPhone(admin(), "972501234567")).toBe(2);
    expect(db.profiles.map((p) => p.notification_opt_in)).toEqual([false, false, true, false]);
    expect(db.profiles[0].marketing_consent_at).toBeNull();
    expect(db.push_subscriptions.map((s) => s.id)).toEqual(["2", "3"]);
  });
  it("works before migration 063 (no consent columns)", async () => {
    missingColumns = true;
    expect(await optOutPhone(admin(), "0529999999")).toBe(1);
    expect(db.profiles[2].notification_opt_in).toBe(false);
  });
});

describe("updateProfile", () => {
  it("saves the consent time when the customer agrees", async () => {
    vi.useFakeTimers({ now: new Date("2027-02-03T10:00:00Z") });
    const { error } = await updateProfile(admin(), "d", consentFields(true, "account"));
    vi.useRealTimers();
    expect(error).toBeNull();
    expect(db.profiles[3]).toMatchObject({
      notification_opt_in: true,
      marketing_consent_at: "2027-02-03T10:00:00.000Z",
      marketing_consent_source: "account",
    });
  });
});

describe("optedOutPhones", () => {
  it("finds refusals of accounts and of guests who wrote on WhatsApp", async () => {
    const out = await optedOutPhones(admin(), ["053-8888888", "0541111111", "0542222222", "0529999999", null]);
    expect([...out].sort()).toEqual(["972538888888", "972541111111"]);
  });
  it("works before migration 054 (no inbox table)", async () => {
    delete db.whatsapp_messages;
    expect((await optedOutPhones(admin(), ["0538888888"])).size).toBe(1);
  });
});
