import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Desk } from "@/lib/staff/work/friday-server";
import { FridayDesk } from "./OpsField";

vi.mock("@/components/staff/StaffShell", () => ({
  StaffPageHeader: ({ title, sub }: { title: string; sub?: string }) => (
    <header>
      <h1>{title}</h1>
      <p>{sub}</p>
    </header>
  ),
}));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: () => {} }) }));

const FRI = "2026-12-25";
const line = (product_id: string, title: string, over = {}) => ({
  product_id,
  title,
  dropped: 10,
  transfers_in: 0,
  transfers_out: 0,
  sold: 4,
  orders: 1,
  donated: 5,
  gap: 0,
  ...over,
});
function closingStall(id: string, name: string, saved: unknown = null) {
  const lines = [line("r", "ורדים")];
  return { stall: { id, name }, dropped: null, lines, totals: { dropped: 10, sold: 4, orders: 1, donated: 5, gap: 0, missing: 0, extra: 0 }, needsNote: false, cashExpected: 200, saved };
}
const stall = (id: string, name: string, over = {}) => ({
  id,
  name,
  sellers: [{ name: "שירה כהן", phone: "050-1111111" }],
  brought: true,
  is_open: false,
  opened_at: null,
  closed_at: null,
  cash_float: null,
  closes_at: "14:00",
  ...over,
});
const product = (id: string, title: string, over = {}) => ({
  id,
  title,
  live: 15,
  toSplit: 15,
  planned: { a: 10, b: 5 },
  plan: { a: 10, b: 5 },
  stallFree: { a: 10, b: 5 },
  pickups: { a: 2, b: 0 },
  undistributed: 0,
  suggested: { a: 10, b: 5 },
  ordered: 20,
  webSold: 5,
  deliveryFree: 0,
  orderable: 15,
  ...over,
});
const order = (id: string, name: string, over = {}) => ({
  id,
  customer_name: name,
  customer_phone: "0502222222",
  created_at: "2026-12-23T10:00:00Z",
  status: "approved",
  payment_method: "bit",
  total_amount: 50,
  items: [{ productId: "r", title: "ורדים", qty: 1, price: 50 }],
  qty: 1,
  delivery: false,
  stall_name: "מרכז",
  holds: true,
  ...over,
});

const desk = (over: Record<string, unknown> = {}): Desk =>
  ({
    friday: FRI,
    today: FRI,
    phase: "friday",
    supplierOrdered: true,
    arrivals: {
      done: false,
      lines: [{ product_id: "r", title: "ורדים", ordered: 20, qty: 20, short: 0 }],
      products: [
        { id: "r", title: "ורדים" },
        { id: "l", title: "ליליות" },
      ],
    },
    missing: [],
    handled: 0,
    split: {
      lockedAt: null,
      mode: "count",
      stalls: [
        { id: "a", name: "מרכז" },
        { id: "b", name: "צפון" },
      ],
      products: [product("r", "ורדים"), product("s", "חמניות", { pickups: {} })],
      done: false,
    },
    planReady: true,
    orders: [],
    courier: null,
    stalls: [stall("a", "מרכז"), stall("b", "צפון")],
    closing: { stalls: [closingStall("a", "מרכז"), closingStall("b", "צפון")], seller: {}, digital: {}, ready: true },
    ...over,
  }) as unknown as Desk;

const counted = { ...desk().arrivals, done: true };
let calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
let answer: () => { ok: boolean; body: unknown } = () => ({ ok: true, body: { ok: true } });
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${FRI}T06:00:00Z`) });
  window.localStorage.clear();
  calls = [];
  answer = () => ({ ok: true, body: { ok: true } });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : {} });
    const a = answer();
    return { ok: a.ok, status: a.ok ? 200 : 409, json: async () => a.body };
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const step = (name: RegExp) => screen.getByRole("button", { name });
const show = (d: Desk, reload = () => {}) => render(<FridayDesk data={d} reload={reload} />);

describe("the ops manager's Friday: one step at a time", () => {
  it("opens the step of the moment, and only it", () => {
    show(desk());
    expect(step(/כמה הגיע/)).toHaveAttribute("aria-current", "step");
    for (const n of [/הזמנות שחסר להן זר/, /לחלק זרים לדוכנים/, /לעקוב אחרי הדוכנים/, /לסכם את היום/]) expect(step(n)).not.toHaveAttribute("aria-current");
    // Another one instead.
    fireEvent.click(step(/לעקוב אחרי הדוכנים/));
    expect(step(/כמה הגיע/)).not.toHaveAttribute("aria-current");
    expect(step(/לעקוב אחרי הדוכנים/)).toHaveAttribute("aria-current", "step");
  });

  it("counted, nothing missing: straight to the split, and the done step shows its result", () => {
    show(desk({ arrivals: counted }));
    expect(step(/לחלק זרים לדוכנים/)).toHaveAttribute("aria-current", "step");
    expect(step(/כמה הגיע/)).toHaveTextContent("הגיעו 20");
    fireEvent.click(step(/כמה הגיע/));
    expect(screen.getByRole("group", { name: "כמה הגיעו: ורדים" })).toBeInTheDocument();
  });

  it("before Friday no step is marked as now, and all can be looked at", () => {
    show(desk({ phase: "before" }));
    expect(screen.queryByText("עכשיו")).toBeNull();
    // Looking ahead: nothing to finish or approve yet.
    for (const n of [/כמה הגיע/, /לחלק זרים לדוכנים/, /לסכם את היום/]) {
      fireEvent.click(step(n));
      expect(screen.queryByRole("button", { name: /סיימתי לספור|החלוקה מוכנה|לאשר ולסגור/ })).toBeNull();
    }
  });

  it("a step has a clear start, and its end leads to the next one", () => {
    show(desk({ phase: "before" }));
    expect(screen.getByRole("heading", { name: "לספור כמה הגיע" })).toBeInTheDocument();
    for (let i = 0; i < 5; i++) fireEvent.click(step(/^לשלב הבא$/));
    expect(screen.getByRole("heading", { name: "לסכם את היום" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "לשלב הבא" })).toBeNull();
  });

  it("the step of the moment is marked", () => {
    show(desk({ arrivals: counted }));
    expect(step(/לחלק זרים לדוכנים/)).toHaveTextContent("עכשיו");
    expect(screen.getAllByText("עכשיו")).toHaveLength(1);
  });
});

describe("counting", () => {
  it("saves by itself, once, after a pause; and can be undone", async () => {
    show(desk());
    const plus = within(screen.getByRole("group", { name: "כמה הגיעו: ורדים" })).getByRole("button", { name: "פחות" });
    fireEvent.click(plus);
    fireEvent.click(plus);
    expect(calls).toHaveLength(0);
    await settle(800);
    expect(calls.map((c) => c.body)).toEqual([{ do: "count", product_id: "r", qty: 18 }]);
    expect(screen.getByText("נשמר ✓ ורדים: 18")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    await settle();
    expect(calls[1].body).toEqual({ do: "count", product_id: "r", qty: 20 });
  });

  it("a failed save keeps the number and offers another try", async () => {
    answer = () => ({ ok: false, body: { error: "אין חיבור" } });
    show(desk());
    fireEvent.click(within(screen.getByRole("group", { name: "כמה הגיעו: ורדים" })).getByRole("button", { name: "פחות" }));
    await settle(800);
    expect(screen.getByRole("alert")).toHaveTextContent("אין חיבור");
    expect(screen.getByRole("spinbutton")).toHaveValue(19);
    answer = () => ({ ok: true, body: { ok: true } });
    fireEvent.click(screen.getByRole("button", { name: "לנסות שוב" }));
    await settle();
    expect(calls).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("another bouquet can be added", async () => {
    show(desk());
    fireEvent.change(screen.getByLabelText("הגיע זר שלא הזמנו"), { target: { value: "l" } });
    fireEvent.click(within(screen.getByRole("group", { name: "כמה הגיעו: ליליות" })).getByRole("button", { name: "עוד" }));
    await settle(800);
    expect(calls[0].body).toEqual({ do: "count", product_id: "l", qty: 1 });
  });
});

describe("orders that can't be filled", () => {
  const missing = [{ product_id: "r", title: "ורדים", short: 1, call: [order("o1", "דנה לוי")], rest: [order("o2", "יוסי")] }];

  it("nothing is sent until the second, clear tap; the money is written out", async () => {
    show(desk({ arrivals: counted, missing }));
    expect(screen.getByRole("link", { name: "להתקשר לדנה" })).toHaveAttribute("href", "tel:0502222222");
    expect(screen.getByRole("link", { name: "וואטסאפ לדנה" }).getAttribute("href")).toContain("wa.me/972502222222");
    fireEvent.click(step(/דנה לוי/));
    fireEvent.click(screen.getByRole("button", { name: "הוחזר כסף" }));
    expect(calls).toHaveLength(0);
    const yes = screen.getByRole("button", { name: "החזרתי ₪50" });
    // A double tap is one request.
    fireEvent.click(yes);
    fireEvent.click(yes);
    await settle();
    expect(calls.map((c) => c.body)).toEqual([{ do: "fix", order_id: "o1", product_id: "r", had: 1, qty: 1, action: "refund" }]);
  });

  it("a swap asks which bouquet, only from what there is", async () => {
    const d = desk({ arrivals: counted, missing });
    d.split.products[1].live = 3;
    d.split.products.push(product("x", "נגמר", { live: 0 }) as unknown as Desk["split"]["products"][number]);
    show(d);
    fireEvent.click(step(/דנה לוי/));
    fireEvent.click(screen.getByRole("button", { name: "הוחלף בזר אחר" }));
    expect(screen.queryByRole("button", { name: "נגמר" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "חמניות" }));
    await settle();
    expect(calls[0].body).toMatchObject({ do: "fix", order_id: "o1", action: "swap", to_id: "s", qty: 1 });
  });

  it("an unpaid order: no money to return", () => {
    show(desk({ arrivals: counted, missing: [{ ...missing[0], call: [order("o1", "דנה לוי", { payment_method: "cash" })] }] }));
    fireEvent.click(step(/דנה לוי/));
    expect(screen.queryByRole("button", { name: "הוחזר כסף" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ויתר על הזר" }));
    expect(screen.getByText(/אין כסף להחזיר/)).toBeInTheDocument();
  });

  it("another customer can be chosen instead", () => {
    show(desk({ arrivals: counted, missing }));
    expect(screen.queryByText("יוסי")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /לבחור לקוח אחר/ }));
    expect(screen.getByText("יוסי")).toBeInTheDocument();
  });
});

describe("the split", () => {
  const lockedSplit = (over = {}) => {
    const d = desk();
    return { ...d.split, lockedAt: `${FRI}T05:00:00Z`, products: [product("r", "ורדים", { live: 17, undistributed: 2 })], ...over };
  };
  const answerSplit = (free: Record<string, number>, undistributed: number) => ({
    ok: true,
    body: { ...lockedSplit(), products: [product("r", "ורדים", { live: 17, stallFree: free, undistributed })] },
  });

  it("only the change is sent, with what was seen; what is left can be split in one tap", async () => {
    show(desk({ arrivals: counted, split: lockedSplit() }));
    fireEvent.click(step(/ורדים/));
    answer = () => answerSplit({ a: 11, b: 6 }, 0);
    fireEvent.click(screen.getByRole("button", { name: "לחלק את ה-2 שנשארו" }));
    await settle();
    expect(calls[0]).toMatchObject({ url: "/api/staff/inventory/split", method: "PUT", body: { distribution: { r: { a: 11, b: 6 } }, seen: { r: { a: 10, b: 5 } } } });
    expect(step(/ורדים/)).toHaveTextContent("חולקו ✓");
  });

  it("a lost answer never moves bouquets twice", async () => {
    show(desk({ arrivals: counted, split: lockedSplit() }));
    fireEvent.click(step(/ורדים/));
    // The server did it, the answer didn't come back.
    answer = () => ({ ok: false, body: { error: "אין חיבור" } });
    fireEvent.click(within(screen.getByRole("group", { name: "ורדים במרכז" })).getByRole("button", { name: "עוד" }));
    await settle(800);
    answer = () => answerSplit({ a: 11, b: 5 }, 1);
    fireEvent.click(screen.getByRole("button", { name: "לנסות שוב" }));
    await settle();
    expect(calls.map((c) => c.method)).toEqual(["PUT", "GET"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("can't give more than there is", () => {
    show(desk({ arrivals: counted, split: lockedSplit({ products: [product("r", "ורדים")] }) }));
    fireEvent.click(step(/ורדים/));
    expect(within(screen.getByRole("group", { name: "ורדים במרכז" })).getByRole("button", { name: "עוד" })).toBeDisabled();
  });

  it("change in the till saves by itself; the closing time comes from the schedule and is only shown", async () => {
    show(desk({ arrivals: counted }));
    fireEvent.change(screen.getByLabelText("עודף בקופה של מרכז"), { target: { value: "200" } });
    await settle(800);
    expect(calls.map((c) => c.body)).toEqual([{ do: "plan", stall_id: "a", cash_float: 200 }]);
    expect(screen.getAllByText("סוגרים ב-14:00")).toHaveLength(2);
    expect(screen.queryByLabelText(/שעת סגירה/)).toBeNull();
  });
});

describe("the stalls now, and the summary", () => {
  const split = { ...desk().split, done: true };

  it("every stall says how many bouquets it has, also before it opens and without orders", () => {
    const d = desk({
      arrivals: counted,
      split,
      stalls: [stall("a", "מרכז", { brought: false }), stall("b", "צפון", { brought: false, is_open: true, opened_at: "x" }), stall("c", "דרום", { brought: false })],
    });
    const quiet = closingStall("a", "מרכז");
    quiet.lines = [{ ...quiet.lines[0], sold: 0, orders: 0 }];
    show({ ...d, closing: { ...d.closing, stalls: [quiet, closingStall("b", "צפון")] } } as unknown as Desk);
    fireEvent.click(step(/לעקוב אחרי הדוכנים/));
    expect(screen.getByRole("button", { name: /^מרכז/ })).toHaveTextContent("10 זרים למכירה");
    expect(screen.getByRole("button", { name: /^צפון/ })).toHaveTextContent("נשארו 5 למכירה");
    expect(screen.getByRole("button", { name: /^דרום/ })).toHaveTextContent("לא חולקו זרים");
  });

  it("after closing time an open stall says so, calmly", () => {
    vi.setSystemTime(new Date(`${FRI}T12:10:00Z`));
    show(desk({ arrivals: counted, split, stalls: [stall("a", "מרכז", { is_open: true, opened_at: `${FRI}T06:00:00Z` }), stall("b", "צפון", { closed_at: `${FRI}T12:01:00Z` })] }));
    expect(screen.getByText("עוד לא סגר (14:00)")).toBeInTheDocument();
    expect(screen.getByText("נסגר ב-14:01")).toBeInTheDocument();
  });

  const o = (id: string, stall_id: string | null, state: string, over = {}) => ({
    id,
    stall_id,
    state,
    customer_name: `לקוח ${id}`,
    customer_phone: "0502222222",
    items: [{ title: "ורדים", qty: 2 }],
    delivery: false,
    address: null,
    notes: null,
    collect: 0,
    ...over,
  });

  it("orders are a step of their own: what is in each, from which stall, who the courier is", () => {
    const orders = [o("1", "a", "done"), o("2", "a", "waiting"), o("3", "b", "courier", { delivery: true, address: "הרצל 1" }), o("5", null, "open")];
    show(desk({ arrivals: counted, split, orders, courier: { name: "דני", phone: "0503333333" } }));
    expect(step(/לעקוב אחרי ההזמנות/)).toHaveAttribute("aria-current", "step");
    const at = within(screen.getByRole("region", { name: "איסוף עצמי" }));
    expect(at.getByText("1 מתוך 3 נאספו")).toBeInTheDocument();
    expect(at.getByRole("button", { name: /^מרכז/ })).toHaveTextContent("1 מחכות");
    expect(at.getByRole("button", { name: /^לקוח 2/ })).toHaveTextContent("2 ורדים");
    // Not paid yet: first, under "צריך לבדוק".
    expect(screen.getByRole("button", { name: /^צריך לבדוק/ })).toHaveTextContent("1");
    expect(at.queryByText("לקוח 5")).toBeNull();
    const away = within(screen.getByRole("region", { name: "משלוחים" }));
    expect(away.getByText("0 מתוך 1 נמסרו")).toBeInTheDocument();
    expect(away.getByRole("button", { name: /^בדרך ללקוח/ })).toHaveTextContent("1");
    fireEvent.click(away.getByRole("button", { name: /^לקוח 3/ }));
    expect(away.getByText("הרצל 1")).toBeInTheDocument();
    expect(away.getByText("יוצא מצפון")).toBeInTheDocument();
    expect(away.getByRole("link", { name: "להתקשר לשליח דני" })).toHaveAttribute("href", expect.stringContaining("tel:"));
    // The stalls' step is only about the stalls.
    fireEvent.click(step(/לעקוב אחרי הדוכנים/));
    fireEvent.click(step(/^מרכז/));
    expect(screen.queryByText("לקוח 2")).toBeNull();
  });

  it("no courier chosen is said; stalls closed with an order left: marked, and the day goes on", () => {
    const orders = [o("3", "a", "waiting", { delivery: true, address: "הרצל 1" })];
    show(desk({ arrivals: counted, split, orders, stalls: [stall("a", "מרכז", { closed_at: `${FRI}T12:01:00Z` }), stall("b", "צפון", { closed_at: `${FRI}T12:01:00Z` })] }));
    expect(step(/לסכם את היום/)).toHaveAttribute("aria-current", "step");
    expect(step(/לעקוב אחרי ההזמנות/)).toHaveTextContent("1 לא הגיעו");
    fireEvent.click(step(/לעקוב אחרי ההזמנות/));
    expect(screen.getByText("עוד לא נבחר שליח לשישי הזה")).toBeInTheDocument();
    fireEvent.click(step(/לעקוב אחרי הדוכנים/));
    expect(step(/^מרכז/)).toHaveTextContent("הזמנה אחת לא יצאה");
  });

  it("a bouquet that is not in the system: name, price and how many, once", async () => {
    show(desk({ arrivals: { ...counted, done: false } }));
    if (!screen.queryByRole("button", { name: "זר חדש" })) fireEvent.click(step(/^לספור/));
    fireEvent.click(screen.getByRole("button", { name: "זר חדש" }));
    const add = screen.getByRole("button", { name: "להוסיף" });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("שם הזר"), { target: { value: " גרברות " } });
    fireEvent.change(screen.getByLabelText("מחיר ללקוח"), { target: { value: "45" } });
    fireEvent.click(add);
    fireEvent.click(add);
    await settle();
    expect(screen.queryByLabelText("שם הזר")).toBeNull();
    expect(calls.map((c) => c.body).filter((b) => b.do === "new")).toEqual([{ do: "new", title: "גרברות", price: 45, qty: 1 }]);
  });

  it("many orders: only the counts show; a stall opens, ten at a time, and a search finds one", () => {
    const orders = Array.from({ length: 40 }, (_, i) => o(String(i + 1), i < 25 ? "a" : "b", "waiting", i > 30 ? { delivery: true, address: `הרצל ${i}` } : {}));
    show(desk({ arrivals: counted, split, orders, courier: { name: "דני", phone: null } }));
    expect(screen.queryByText(/^לקוח \d/)).toBeNull();
    const at = within(screen.getByRole("region", { name: "איסוף עצמי" }));
    fireEvent.click(at.getByRole("button", { name: /^מרכז/ }));
    expect(screen.getAllByText(/^לקוח \d/)).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "עוד 15" }));
    expect(screen.getAllByText(/^לקוח \d/)).toHaveLength(25);
    fireEvent.change(screen.getByLabelText("חיפוש הזמנה"), { target: { value: "לקוח 40" } });
    expect(screen.getAllByText(/^לקוח \d/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^לקוח 40/ })).toHaveTextContent("מחכה לשליח");
  });

  it("the manager only follows the orders: calls and messages, nothing to mark", () => {
    show(
      desk({ arrivals: counted, split, orders: [o("1", "a", "done"), o("2", "a", "waiting", { collect: 100 }), o("3", "a", "courier", { delivery: true, address: "הרצל 1" }), o("5", "a", "open")] }),
    );
    expect(screen.queryByText("לקוח 1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^הגיעו ללקוחות/ }));
    expect(screen.getByText("לקוח 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^לקוח 5/ }));
    expect(screen.getByText(/מחכה לאישור תשלום של/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^לקוח 2/ }));
    expect(screen.getByText(/לקבל ₪100 במזומן/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "להתקשר" })).toBeInTheDocument();
    for (const name of ["הלקוח אסף", "נמסר לשליח", "נמסר ללקוח"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  const allClosed = [stall("a", "מרכז", { closed_at: `${FRI}T12:01:00Z` }), stall("b", "צפון", { closed_at: `${FRI}T12:01:00Z` })];

  const approve = () => screen.getByRole("button", { name: "לאשר ולסגור את היום" });

  it("proposes what should be left; two ✓ and the day is approved, with no other question", async () => {
    show(desk({ arrivals: counted, split, stalls: allClosed }));
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText("₪400")).toBeInTheDocument();
    expect(screen.queryByText(/למי הולכים/)).toBeNull();
    expect(screen.queryByLabelText("כמה מזומן יש בסוף")).toBeNull();
    expect(approve()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "נכון: זרים שאמורים להישאר" }));
    expect(approve()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "נכון: מזומן שאמור להיות בסוף" }));
    fireEvent.click(approve());
    await settle();
    expect(calls[0].body).toEqual({ do: "close", left: { r: 10 }, cash: null, to: null, note: "" });
  });

  it("a fix asks why, stays after leaving the page, and the morning's change is taken off the cash", async () => {
    const d = desk({ arrivals: counted, split, stalls: allClosed });
    const seller = { a: { left: { r: 5 }, cash: 290, openingCash: 100, at: "2026-01-01T12:00:00Z" }, b: { left: { r: 5 }, cash: 300, openingCash: 100, at: "2026-01-01T12:00:00Z" } };
    const withCounts = { ...d, closing: { ...d.closing, seller } } as unknown as Desk;
    show(withCounts);
    // 290 + 300 in the tills, 200 of it the change.
    expect(screen.getByText("₪590")).toBeInTheDocument();
    expect(screen.getByText(/עודף מהבוקר ₪200/)).toBeInTheDocument();
    expect(screen.getByText(/מרכז: חסרים ₪10/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "נכון: זרים שאמורים להישאר" }));
    fireEvent.click(screen.getByRole("button", { name: "לתקן: מזומן שאמור להיות בסוף" }));
    fireEvent.change(screen.getByLabelText("כמה מזומן יש בסוף"), { target: { value: "570" } });
    expect(approve()).toBeDisabled();
    expect(screen.getByText("חסר למה המספר שונה")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("למה המזומן שונה?"), { target: { value: "קנינו סרט" } });
    cleanup();
    show(withCounts);
    expect(screen.getByLabelText("כמה מזומן יש בסוף")).toHaveValue("570");
    fireEvent.click(approve());
    await settle();
    expect(calls[0].body).toEqual({ do: "close", left: { r: 10 }, cash: 370, to: null, note: "מזומן: קנינו סרט" });
  });

  it("approved: the summary shows, and a fix can still be approved", () => {
    const saved = { cash_counted: 200, gap_note: "זרים: נשברו שניים", closed_at: "x", donated: { r: 5 } };
    const d = desk({ arrivals: counted, split, stalls: allClosed });
    show({ ...d, closing: { ...d.closing, stalls: [closingStall("a", "מרכז", saved), closingStall("b", "צפון", saved)] } } as unknown as Desk);
    expect(step(/לסכם את היום/)).toHaveAttribute("aria-current", "step");
    expect(screen.queryByRole("button", { name: /לאשר/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "לתקן: זרים שאמורים להישאר" }));
    fireEvent.click(screen.getByRole("button", { name: "עוד" }));
    expect(screen.getByRole("button", { name: "לאשר שוב" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("למה מספר הזרים שונה?"), { target: { value: "טעות בספירה" } });
    expect(screen.getByRole("button", { name: "לאשר שוב" })).toBeEnabled();
  });
});
