// A tiny in-memory stand-in for the Supabase admin client, for tests that follow
// real numbers (stock, orders, stalls) through several steps. Rows come back as
// copies, every filter used by the staff code works, and the stock functions
// behave like the database's: they never go below zero.

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

type Pred = (r: Row) => boolean;

/** Unique keys, for upsert and to refuse a second insert. */
const KEYS: Record<string, string[]> = {
  system_settings: ["key"],
  business_weeks: ["week_start"],
  supplier_order_lines: ["week_start", "product_id"],
  stall_plan: ["week_start", "stall_id", "product_id"],
  stall_inventory: ["stall_id", "product_id"],
  stall_counts: ["work_date", "stall_id", "kind"],
  stall_closings: ["work_date", "stall_id"],
  stall_day_plan: ["work_date", "stall_id"],
  inventory: ["product_id"],
};

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
const cmp = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const isNull = (v: unknown) => v === null || v === undefined;

function test(op: string, have: unknown, want: unknown): boolean {
  if (op === "is") return want === null || want === "null" ? isNull(have) : have === want;
  if (isNull(have)) return false;
  if (op === "eq" && typeof have === "object") return JSON.stringify(have) === want;
  if (op === "eq") return String(have) === String(want);
  if (op === "neq") return String(have) !== String(want);
  if (op === "gt") return cmp(have, want) > 0;
  if (op === "gte") return cmp(have, want) >= 0;
  if (op === "lt") return cmp(have, want) < 0;
  if (op === "lte") return cmp(have, want) <= 0;
  throw new Error(`fake admin: filter ${op}`);
}

/** jsonb @>: every wanted element is found in what is there. */
function contains(have: unknown, want: unknown): boolean {
  if (Array.isArray(want)) return Array.isArray(have) && want.every((w) => have.some((h) => contains(h, w)));
  if (want && typeof want === "object") {
    return Boolean(have) && typeof have === "object" && Object.entries(want).every(([k, v]) => contains((have as Row)[k], v));
  }
  return have === want;
}

/** PostgREST "or": a.eq.1,and(b.is.null,c.gte."x") */
function parseOr(text: string): Pred {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === "(") depth++;
    if (!quoted && ch === ")") depth--;
    if (ch === "," && depth === 0 && !quoted) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  const preds = parts.map((p): Pred => {
    const group = /^(and|or)\((.*)\)$/.exec(p);
    if (group) {
      if (group[1] === "or") return parseOr(group[2]);
      const inner = group[2].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => parseOr(x));
      return (r) => inner.every((f) => f(r));
    }
    const [col, op, ...rest] = p.split(".");
    const val = rest.join(".").replace(/^"|"$/g, "");
    return (r) => test(op, r[col], val);
  });
  return (r) => preds.some((f) => f(r));
}

export function createFakeAdmin(tables: Tables, opts: { missing?: string[] } = {}) {
  let nextId = 1;
  const rows = (t: string) => (tables[t] ??= []);
  const find = (t: string, match: Row) => rows(t).find((r) => Object.entries(match).every(([k, v]) => r[k] === v));

  class Query implements PromiseLike<{ data: unknown; error: unknown }> {
    private preds: Pred[] = [];
    private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    private values: Row[] = [];
    private patch: Row = {};
    private conflict: string[] = [];
    private ignore = false;
    private returning = false;
    private sorts: { col: string; asc: boolean }[] = [];
    private max: number | null = null;
    private mode: "many" | "single" | "maybe" = "many";
    constructor(private table: string) {}
    select() {
      this.returning = true;
      return this;
    }
    insert(v: Row | Row[]) {
      this.op = "insert";
      this.values = Array.isArray(v) ? v : [v];
      return this;
    }
    upsert(v: Row | Row[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
      this.op = "upsert";
      this.values = Array.isArray(v) ? v : [v];
      this.conflict = o.onConflict?.split(",").map((x) => x.trim()) ?? KEYS[this.table] ?? ["id"];
      this.ignore = o.ignoreDuplicates === true;
      return this;
    }
    update(v: Row) {
      this.op = "update";
      this.patch = v;
      return this;
    }
    delete() {
      this.op = "delete";
      return this;
    }
    private add(op: string, col: string, v: unknown) {
      this.preds.push((r) => test(op, r[col], v));
      return this;
    }
    eq(c: string, v: unknown) {
      return this.add("eq", c, v);
    }
    neq(c: string, v: unknown) {
      return this.add("neq", c, v);
    }
    gt(c: string, v: unknown) {
      return this.add("gt", c, v);
    }
    gte(c: string, v: unknown) {
      return this.add("gte", c, v);
    }
    lt(c: string, v: unknown) {
      return this.add("lt", c, v);
    }
    lte(c: string, v: unknown) {
      return this.add("lte", c, v);
    }
    is(c: string, v: unknown) {
      return this.add("is", c, v);
    }
    not(c: string, op: string, v: unknown) {
      this.preds.push((r) => !test(op, r[c], v));
      return this;
    }
    in(c: string, list: unknown[]) {
      this.preds.push((r) => list.map(String).includes(String(r[c])));
      return this;
    }
    contains(c: string, v: unknown) {
      const want = typeof v === "string" ? JSON.parse(v) : v;
      this.preds.push((r) => contains(r[c], want));
      return this;
    }
    or(text: string) {
      this.preds.push(parseOr(text));
      return this;
    }
    order(col: string, o: { ascending?: boolean } = {}) {
      this.sorts.push({ col, asc: o.ascending !== false });
      return this;
    }
    limit(n: number) {
      this.max = n;
      return this;
    }
    single() {
      this.mode = "single";
      return this;
    }
    maybeSingle() {
      this.mode = "maybe";
      return this;
    }
    private stamp(r: Row): Row {
      const id = String(nextId++).padStart(6, "0");
      return { ...(KEYS[this.table] ? {} : { id }), created_at: `2026-12-25T00:00:00.${id.slice(-3)}Z`, ...clone(r) };
    }
    private run(): { data: unknown; error: unknown } {
      if (opts.missing?.includes(this.table)) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${this.table}'` } };
      const all = rows(this.table);
      let hit: Row[] = [];
      if (this.op === "insert") {
        const key = KEYS[this.table];
        for (const v of this.values) {
          if (key && find(this.table, Object.fromEntries(key.map((k) => [k, v[k]])))) return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        hit = this.values.map((v) => this.stamp(v));
        all.push(...hit);
      } else if (this.op === "upsert") {
        for (const v of this.values) {
          const have = find(this.table, Object.fromEntries(this.conflict.map((k) => [k, v[k]])));
          if (have) {
            if (!this.ignore) Object.assign(have, clone(v));
            hit.push(have);
          } else {
            const r = this.stamp(v);
            all.push(r);
            hit.push(r);
          }
        }
      } else {
        hit = all.filter((r) => this.preds.every((p) => p(r)));
        if (this.op === "update") for (const r of hit) Object.assign(r, clone(this.patch));
        if (this.op === "delete") tables[this.table] = all.filter((r) => !hit.includes(r));
      }
      if (this.op !== "select" && !this.returning) return { data: null, error: null };
      const out = [...hit];
      for (const s of [...this.sorts].reverse()) out.sort((a, b) => (s.asc ? 1 : -1) * cmp(a[s.col], b[s.col]));
      const cut = clone(this.max === null ? out : out.slice(0, this.max));
      if (this.mode === "many") return { data: cut, error: null };
      if (cut.length > 1) return { data: null, error: { code: "PGRST116", message: "more than one row" } };
      if (cut.length === 0) return { data: null, error: this.mode === "single" ? { code: "PGRST116", message: "no rows" } : null };
      return { data: cut[0], error: null };
    }
    then<A, B>(ok?: ((v: { data: unknown; error: unknown }) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
      // One turn later, like a real request: two callers can interleave.
      return new Promise<{ data: unknown; error: unknown }>((done, fail) => {
        setImmediate(() => {
          try {
            done(this.run());
          } catch (e) {
            fail(e);
          }
        });
      }).then(ok, bad);
    }
  }

  const rpc = async (name: string, a: Row): Promise<{ data: unknown; error: unknown }> => {
    await new Promise((r) => setImmediate(r));
    if (name === "stall_stock_adjust") {
      let r = find("stall_inventory", { stall_id: a.p_stall, product_id: a.p_product });
      if (!r) {
        r = { stall_id: a.p_stall, product_id: a.p_product, stock: 0, initial_stock: 0 };
        rows("stall_inventory").push(r);
      }
      const next = Number(r.stock) + Number(a.p_delta);
      if (next < 0) return { data: null, error: null };
      r.stock = next;
      return { data: next, error: null };
    }
    let r = find("inventory", { product_id: a.p_product_id });
    if (!r && name === "increment_inventory") {
      // As the real function: a product with no stock row gets one.
      r = { product_id: a.p_product_id, live_stock_count: 0 };
      rows("inventory").push(r);
    }
    if (!r) return { data: null, error: null };
    const next = Number(r.live_stock_count) + (name === "increment_inventory" ? Number(a.p_qty) : -Number(a.p_qty));
    if (next < 0) return { data: null, error: null };
    r.live_stock_count = next;
    return { data: next, error: null };
  };

  return { from: (t: string) => new Query(t), rpc, tables };
}
