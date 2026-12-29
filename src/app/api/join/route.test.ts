import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashPin, verifyPin } from "@/lib/staff/pin";
import { POST } from "./route";

type Err = { code?: string; message?: string } | null;
let countRes: { count: number | null; error: Err };
let probeError: Err;
let insertError: Err;
let first: { id: string; pin_hash: string | null } | null;
const updated: Record<string, unknown>[] = [];
const inserted: Record<string, unknown>[] = [];
const tables: string[] = [];
let ip = 0;

function send(extra: object = {}, addr?: string) {
  return POST(
    new Request("http://localhost/api/join", {
      method: "POST",
      headers: { "x-forwarded-for": addr ?? `10.0.0.${++ip}` },
      body: JSON.stringify({ full_name: "נועה לוי", phone: "050-1234567", work_types: ["stall_seller"], pin: "2580", pin_confirm: "2580", ...extra }),
    }),
  );
}

beforeEach(() => {
  countRes = { count: 0, error: null };
  probeError = null;
  insertError = null;
  first = null;
  updated.length = 0;
  inserted.length = 0;
  tables.length = 0;
  vi.mocked(createAdminClient).mockReturnValue({
    from: (table: string) => {
      tables.push(table);
      return {
        select: (_c: string, o?: object) => ({
          eq: o ? async () => countRes : () => ({ eq: () => ({ maybeSingle: async () => ({ data: first }) }) }),
          limit: async () => ({ data: [], error: probeError }) }),
        update: (patch: Record<string, unknown>) => ({ eq: () => ({ eq: async () => (updated.push(patch), { error: null }) }) }),
        insert: async (row: Record<string, unknown>) => {
          inserted.push(row);
          return { error: insertError };
        },
      };
    },
  } as never);
});

describe("POST /api/join", () => {
  it("leaves a sign-up with a hash, never the code, a role or a status from outside", async () => {
    const res = await send({ role: "owner", roles: ["owner"], status: "approved", employee_id: "x", id: "y" });
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(Object.keys(inserted[0]).sort()).toEqual(["full_name", "phone", "pin_hash", "work_types"]);
    expect(JSON.stringify(inserted[0])).not.toContain('"2580"');
    expect(await verifyPin("2580", inserted[0].pin_hash as string)).toBe(true);
  });

  it("gives the same answer for a phone that already waits, and never looks at the employees", async () => {
    const fresh = await send();
    insertError = { code: "23505", message: "uq_worker_applications_open_phone" };
    const known = await send();
    expect(known.status).toBe(fresh.status);
    expect(await known.text()).toBe(await fresh.text());
    expect(new Set(tables)).toEqual(new Set(["worker_applications"]));
  });

  it("the same phone with another code: neither code is kept; the same code changes nothing", async () => {
    insertError = { code: "23505" };
    first = { id: "a", pin_hash: await hashPin("2580") };
    expect((await send()).status).toBe(200);
    expect(updated).toHaveLength(0);
    first = { id: "a", pin_hash: await hashPin("7391") };
    expect(await (await send()).json()).toEqual({ ok: true });
    expect(updated).toEqual([{ pin_hash: null }]);
  });

  it("says the sign-up isn't open before migration 064", async () => {
    countRes = { count: null, error: { message: "" } };
    probeError = { code: "PGRST205", message: "Could not find the table" };
    const res = await send();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("עוד לא פתוחה");
    expect(inserted).toHaveLength(0);
  });

  it("refuses bad details before touching the database", async () => {
    for (const bad of [{ pin: "1234", pin_confirm: "1234" }, { phone: "123" }, { work_types: ["owner"] }, { pin_confirm: "9999" }, { full_name: "א".repeat(5000) }]) {
      expect((await send(bad)).status).toBe(400);
    }
    expect(tables).toHaveLength(0);
  });

  it("a bot that fills the hidden field gets the usual answer and nothing is kept", async () => {
    const res = await send({ website: "http://spam" });
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(tables).toHaveLength(0);
  });

  it("stops after 5 from one address, and when the list is full", async () => {
    for (let i = 0; i < 5; i++) expect((await send({}, "9.9.9.9")).status).toBe(200);
    expect((await send({}, "9.9.9.9")).status).toBe(429);
    countRes = { count: 200, error: null };
    expect((await send()).status).toBe(429);
  });

  it("a database error is an error, without details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    insertError = { code: "XX000", message: "secret detail" };
    const res = await send();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret");
  });
});
