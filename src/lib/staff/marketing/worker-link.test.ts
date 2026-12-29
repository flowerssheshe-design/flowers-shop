import { describe, expect, it, vi } from "vitest";
import { isValidSlug } from "./slug";
import { ownLinkFor } from "./worker-link";

vi.mock("server-only", () => ({}));

type Row = { id: string; slug: string; is_active: boolean; employee_id: string };
const me = { id: "3f2a9c1e-0000-4000-8000-000000000000", full_name: "נועה" };

/** Just enough of the client for one table. `onInsert` runs before each insert. */
function fake(rows: Row[], opts: { onInsert?: () => void; readError?: { message: string } } = {}) {
  const admin = {
    from: () => ({
      select: () => ({
        eq: (_c: string, id: string) => ({
          order: async () => (opts.readError ? { data: null, error: opts.readError } : { data: rows.filter((r) => r.employee_id === id), error: null }),
        }),
      }),
      insert: async (v: { slug: string; employee_id: string }) => {
        opts.onInsert?.();
        if (rows.some((r) => r.slug === v.slug)) return { error: { code: "23505" } };
        rows.push({ id: `n${rows.length}`, is_active: true, ...v });
        return { error: null };
      },
    }),
  };
  return admin as unknown as Parameters<typeof ownLinkFor>[0];
}

describe("a worker's own link", () => {
  it("is made once, and is the same on the next visit", async () => {
    const rows: Row[] = [];
    const first = await ownLinkFor(fake(rows), me);
    expect(first).toEqual({ ids: ["n0"], slug: "lev-9676", off: false });
    expect(isValidSlug(first.slug!)).toBe(true);
    expect(await ownLinkFor(fake(rows), me)).toEqual(first);
    expect(rows).toHaveLength(1);
  });
  it("takes another code when someone has this one", async () => {
    const rows: Row[] = [{ id: "x", slug: "lev-9676", is_active: true, employee_id: "other" }];
    expect((await ownLinkFor(fake(rows), me)).slug).toBe("lev-6080");
  });
  it("two visits at once still make one link", async () => {
    const rows: Row[] = [];
    const onInsert = () => {
      if (rows.length === 0) rows.push({ id: "same", slug: "lev-9676", is_active: true, employee_id: me.id });
    };
    expect(await ownLinkFor(fake(rows, { onInsert }), me)).toEqual({ ids: ["same"], slug: "lev-9676", off: false });
    expect(rows).toHaveLength(1);
  });
  it("switched off by the owner: no new one", async () => {
    const rows: Row[] = [{ id: "a", slug: "lev-1", is_active: false, employee_id: me.id }];
    expect(await ownLinkFor(fake(rows), me)).toEqual({ ids: ["a"], slug: null, off: true });
    expect(rows).toHaveLength(1);
  });
  it("an owner only looks; before migration 060 there is nothing", async () => {
    const rows: Row[] = [];
    expect(await ownLinkFor(fake(rows), me, false)).toEqual({ ids: [], slug: null, off: false });
    expect(await ownLinkFor(fake(rows, { readError: { message: "column employee_id does not exist" } }), me)).toMatchObject({ slug: null });
    await expect(ownLinkFor(fake(rows, { readError: { message: "timeout" } }), me)).rejects.toBeTruthy();
    expect(rows).toHaveLength(0);
  });
});
