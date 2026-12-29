import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DriverView, type DriverData } from "./DriverView";

vi.mock("@/components/staff/StaffShell", () => ({
  StaffPageHeader: ({ title, sub }: { title: string; sub?: string }) => (
    <header>
      <h1>{title}</h1>
      <p>{sub}</p>
    </header>
  ),
}));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: () => {} }) }));

const NOON = new Date("2026-12-25T10:00:00Z"); // 12:00 in Israel
const data = (over: Partial<DriverData> = {}): DriverData => ({
  friday: "2026-12-25",
  source: "supplier",
  lines: [{ product_id: "p", title: "זר ורדים", qty: 5 }],
  products: [{ id: "p", title: "זר ורדים" }],
  stalls: [
    { id: "a", name: "פינתי", location: "הרצל 1", is_open: true },
    { id: "b", name: "צפונית", location: null, is_open: true },
  ],
  scheduled: { a: [{ name: "שירה כהן", phone: "050-1111111", start_time: "08:00", end_time: "14:00" }] },
  distributedToday: { a: { p: 3 }, b: { p: 2 } },
  marks: { ready: true, supplierChecked: false, collected: {} },
  toPay: 150,
  paid: null,
  ...over,
});
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const drop = { qty: {}, at: "2026-12-25T07:00:00Z", by: null };
let calls: { url: string; method: string; body: unknown }[] = [];
let answer: { ok: boolean; body: unknown } = { ok: true, body: { ok: true } };

beforeEach(() => {
  vi.useFakeTimers({ now: NOON });
  calls = [];
  answer = { ok: true, body: { ok: true } };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
    return { ok: answer.ok, status: answer.ok ? 200 : 500, json: async () => answer.body };
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("DriverView jobs", () => {
  it("both jobs: folding opens at any time, before the round is done, and back", () => {
    render(<DriverView data={data({ jobs: { drive: true, fold: true } })} reload={() => {}} />);
    expect(title()).toBe("איסוף ופיזור");
    fireEvent.click(screen.getByRole("button", { name: "פירוק דוכנים" }));
    expect(title()).toBe("פירוק דוכנים");
    expect(screen.getAllByText(/עוד פתוח/)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "איסוף מהספק" }));
    expect(title()).toBe("איסוף ופיזור");
  });

  it("both jobs: opens on folding once every stall is done", () => {
    render(<DriverView data={data({ jobs: { drive: true, fold: true }, drops: { a: drop, b: drop } })} reload={() => {}} />);
    expect(title()).toBe("פירוק דוכנים");
  });

  it("one job: its page only, no switch", () => {
    render(<DriverView data={data({ jobs: { drive: true, fold: false } })} reload={() => {}} />);
    expect(title()).toBe("איסוף ופיזור");
    expect(screen.queryByRole("button", { name: "פירוק דוכנים" })).toBeNull();
    cleanup();
    render(<DriverView data={data({ jobs: { drive: false, fold: true } })} reload={() => {}} />);
    expect(title()).toBe("פירוק דוכנים");
    expect(screen.queryByRole("button", { name: "איסוף מהספק" })).toBeNull();
  });
});

describe("DriverView: bringing", () => {
  it("shows the list and the total to pay, with no counting", () => {
    render(<DriverView data={data()} reload={() => {}} />);
    expect(screen.getByText("₪150")).toBeInTheDocument();
    expect(screen.getByText("5 זרים")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "זר ורדים" })).toBeNull();
    expect(screen.queryByText("הגיע אחר במקום")).toBeNull();
  });

  it("one tap for the exact amount; typing another one saves by itself", async () => {
    render(<DriverView data={data()} reload={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "בדיוק ₪150" }));
    await settle();
    expect(calls).toEqual([{ url: "/api/staff/supply/paid", method: "PATCH", body: { paid: 150 } }]);
    expect(screen.getByText("נשמר ✓ שולמו ₪150")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("כמה שילמת לספק"), { target: { value: "160" } });
    expect(calls).toHaveLength(1);
    await settle(1000);
    expect(calls[1].body).toEqual({ paid: 160 });
  });

  it("a failed save keeps the amount and offers another try", async () => {
    answer = { ok: false, body: { error: "אין חיבור" } };
    render(<DriverView data={data()} reload={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "בדיוק ₪150" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("אין חיבור");
    expect(screen.getByLabelText("כמה שילמת לספק")).toHaveValue("150");
    answer = { ok: true, body: { ok: true } };
    fireEvent.click(screen.getByRole("button", { name: "לנסות שוב" }));
    await settle();
    expect(calls).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("one tap marks a stall, and the undo takes it back", async () => {
    render(<DriverView data={data()} reload={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "סיימתי בפינתי" }));
    await settle();
    expect(calls).toEqual([{ url: "/api/staff/supply/drop", method: "POST", body: { stall_id: "a" } }]);
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    await settle();
    expect(calls[1]).toEqual({ url: "/api/staff/supply/drop", method: "DELETE", body: { stall_id: "a" } });
  });

  it("a mark that failed goes back", async () => {
    answer = { ok: false, body: { error: "x" } };
    render(<DriverView data={data()} reload={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "סיימתי בפינתי" }));
    await settle();
    expect(screen.getByRole("button", { name: "סיימתי בפינתי" })).toHaveAttribute("aria-pressed", "false");
  });

  it("before Friday the stalls can't be marked", () => {
    vi.setSystemTime(new Date("2026-12-24T10:00:00Z"));
    render(<DriverView data={data()} reload={() => {}} />);
    expect(screen.getByRole("button", { name: "סיימתי בפינתי" })).toBeDisabled();
    expect(screen.getByText("מסמנים ביום שישי")).toBeInTheDocument();
  });
});

describe("DriverView: folding", () => {
  const fold = (over: Partial<DriverData>) => data({ jobs: { drive: false, fold: true }, closesAt: { a: "14:00", b: "14:00" }, ...over });

  it("says until when, and after that who hasn't closed yet", () => {
    render(<DriverView data={fold({})} reload={() => {}} />);
    expect(screen.getAllByText(/פתוח עד 14:00/)).toHaveLength(2);
    cleanup();
    vi.setSystemTime(new Date("2026-12-25T12:10:00Z"));
    const stalls = data().stalls.map((s) => ({ ...s, is_open: s.id === "a" }));
    render(<DriverView data={fold({ stalls, closedAt: { b: "2026-12-25T12:01:00Z" } })} reload={() => {}} />);
    expect(screen.getByText(/עוד לא סגר \(14:00\)/)).toBeInTheDocument();
    expect(screen.getByText(/סגר ב-14:01/)).toBeInTheDocument();
    // Collected only after the seller closed; the open one can be called.
    expect(screen.queryByRole("button", { name: "אספתי את פינתי" })).toBeNull();
    expect(screen.getByRole("button", { name: "אספתי את צפונית" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "להתקשר לשירה" })).toHaveAttribute("href", "tel:0501111111");
  });

  it("a stall that hasn't opened isn't waiting to be collected", () => {
    const stalls = data().stalls.map((s) => ({ ...s, is_open: false }));
    render(<DriverView data={fold({ stalls })} reload={() => {}} />);
    expect(screen.getAllByText(/עוד לא נפתח/)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /אספתי/ })).toBeNull();
  });
});
