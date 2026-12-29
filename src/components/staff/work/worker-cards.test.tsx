import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MyLinkResponse } from "@/lib/staff/marketing/link-stats";
import type { MyFriday, MyFridaysResponse } from "@/lib/staff/work/friday-requests";
import { FridayRequest } from "./FridayRequest";
import { MyLinkCard } from "./MyLinkCard";
import { MyPayCard } from "./MyPayCard";

vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: vi.fn() }) }));

let answer: unknown;
let refuse: string | null;
const puts: unknown[] = [];

/** A small server: a PUT is kept, so the next GET has it. */
beforeEach(() => {
  puts.length = 0;
  refuse = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return new Response(JSON.stringify(answer));
      const body = JSON.parse(String(init.body)) as { friday: string; jobs: MyFriday["jobs"] };
      puts.push(body);
      if (_url.includes("/payout")) return new Response(JSON.stringify({ ok: true }));
      if (refuse) return new Response(JSON.stringify({ error: refuse }), { status: 409 });
      const a = answer as MyFridaysResponse;
      answer = { ...a, fridays: a.fridays.map((f) => (f.date === body.friday ? { ...f, jobs: body.jobs, state: body.jobs.length ? "waiting" : "none" } : f)) };
      return new Response(JSON.stringify({ ok: true }));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The row is on screen and its first effects have run. */
async function row(name: RegExp) {
  await screen.findByRole("button", { name });
  await act(async () => {});
  return screen.getByRole("button", { name });
}

const friday = (date: string, over: Partial<MyFriday> = {}): MyFriday => ({ date, state: "none", jobs: [], placements: [], ...over });
const two = (first: Partial<MyFriday> = {}) => [friday("2027-01-01", first), friday("2027-01-08")];

describe("אני יכול לעבוד בשישי", () => {
  it("one job: a tap asks, another takes it back", async () => {
    answer = { ready: true, jobs: ["folder"], fridays: two() } satisfies MyFridaysResponse;
    render(<FridayRequest />);
    fireEvent.click(await row(/שישי 1\.1/));
    expect(await screen.findByText("נשמר ✓")).toBeTruthy();
    const on = screen.getByRole("button", { name: /שישי 1\.1/ });
    expect(on).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(on);
    expect(await screen.findByText("הבקשה בוטלה ✓")).toBeTruthy();
    expect(puts).toEqual([
      { friday: "2027-01-01", jobs: ["folder"] },
      { friday: "2027-01-01", jobs: [] },
    ]);
  });
  it("more jobs: open, choose, and quick taps end with the last choice", async () => {
    answer = { ready: true, jobs: ["stall_seller", "folder"], fridays: two() } satisfies MyFridaysResponse;
    render(<FridayRequest />);
    fireEvent.click(await row(/שישי 8\.1/));
    expect(screen.queryByRole("button", { name: "שליח" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "מוכר בדוכן" }));
    fireEvent.click(screen.getByRole("button", { name: "מקפל" }));
    fireEvent.click(screen.getByRole("button", { name: "מוכר בדוכן" }));
    await waitFor(() => expect(puts.at(-1)).toEqual({ friday: "2027-01-08", jobs: ["folder"] }));
    await waitFor(() => expect(screen.getByRole("button", { name: "לבטל את הבקשה" })).toBeTruthy());
  });
  it("in the plan: where and when, and nothing to change", async () => {
    answer = {
      ready: true,
      jobs: ["stall_seller"],
      fridays: two({ state: "scheduled", placements: [{ kind: "stall", label: "דוכן צפון", start: "09:00", end: "14:00" }] }),
    } satisfies MyFridaysResponse;
    render(<FridayRequest />);
    expect(await screen.findByText(/דוכן צפון/)).toBeTruthy();
    expect(screen.getByText("09:00–14:00")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /שישי 1\.1/ })).toBeNull();
  });
  it("each job says the hours, the pay by the hour and what is expected", async () => {
    const offers: MyFriday["offers"] = [
      { job: "stall_seller", start: "09:00", end: "14:00", rate: { type: "hourly", rate: 35 }, amount: 175 },
      { job: "courier", start: null, end: null, rate: { type: "per_shift", rate: 150 }, amount: 150 },
      { job: "folder", start: "14:00", end: "16:00", rate: null, amount: null },
    ];
    answer = { ready: true, jobs: ["stall_seller", "courier", "folder"], fridays: two({ offers }) } satisfies MyFridaysResponse;
    render(<FridayRequest />);
    // Open by itself: nothing to look for.
    const seller = await row(/^מוכר בדוכן/);
    expect(seller).toHaveTextContent("09:00–14:00 · ₪35 לשעה");
    expect(seller).toHaveTextContent("צפוי ₪175");
    expect(screen.getByRole("button", { name: /^שליח/ })).toHaveTextContent("שעות לפי המשלוחיםצפוי ₪150");
    expect(screen.getByRole("button", { name: /^מקפל/ })).toHaveTextContent("השכר עוד לא נקבע");
  });
  it("a refusal is said, with another try, and the choice stays", async () => {
    answer = { ready: true, jobs: ["folder"], fridays: two() } satisfies MyFridaysResponse;
    refuse = "אין חיבור";
    render(<FridayRequest />);
    fireEvent.click(await row(/שישי 1\.1/));
    expect(await screen.findByText("אין חיבור")).toBeTruthy();
    expect(screen.getByRole("button", { name: /שישי 1\.1/ })).toHaveAttribute("aria-pressed", "true");
    refuse = null;
    fireEvent.click(screen.getByRole("button", { name: "לנסות שוב" }));
    expect(await screen.findByText("נשמר ✓")).toBeTruthy();
  });
  it("nothing for an owner or before migration 064", async () => {
    for (const a of [{ ready: true, jobs: [], fridays: [] }, { ready: false, jobs: ["folder"], fridays: two() }] satisfies MyFridaysResponse[]) {
      answer = a;
      const { container } = render(<FridayRequest />);
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      expect(container.textContent).toBe("");
      cleanup();
    }
  });
});

describe("הקישור שלי", () => {
  const base: MyLinkResponse = { isOwner: false, link: { slug: "lev-1234" }, off: false, rate: 0, week: { orders: 3, earned: 0 }, all: { orders: 8, earned: 0 }, waiting: 1, coming: 1 };
  it("no money is promised when none is set", async () => {
    answer = base;
    const { container } = render(<MyLinkCard data={answer as MyLinkResponse} />);
    fireEvent.click(await screen.findByRole("button", { name: /הקישור שלי/ }));
    expect(container.textContent).toContain("4 הזמנות השבוע");
    expect(container.textContent).not.toContain("₪");
    expect(screen.getByRole("link").getAttribute("href")).toContain(encodeURIComponent("/go/lev-1234"));
  });
  it("shows the rate, this week and in all", async () => {
    answer = { ...base, rate: 5, week: { orders: 1, earned: 5 }, all: { orders: 8, earned: 32.5 } };
    const { container } = render(<MyLinkCard data={answer as MyLinkResponse} />);
    fireEvent.click(await screen.findByRole("button", { name: /2 הזמנות השבוע · יעבירו לך ₪10/ }));
    expect(container.textContent).toContain("9 הזמנות · ₪37.5");
  });
  it("nothing without a link", async () => {
    answer = { ...base, link: null, off: true };
    const { container } = render(<MyLinkCard data={answer as MyLinkResponse} />);
    expect(container.textContent).toBe("");
  });
});

describe("המשכורת המשוערת", () => {
  const pay = { weekStart: "2026-12-27", work: 175, responsibility: 0, extras: 0, hasShift: true, paid: 0 };
  it("adds the link, says when, and saves how to pay with one tap", async () => {
    answer = {};
    render(<MyPayCard pay={pay} link={15} payout={{ method: null, note: null }} />);
    expect(screen.getByText("₪190")).toBeTruthy();
    expect(screen.getByText("תשלום במוצ״ש 2.1")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "מזומן" }));
    await waitFor(() => expect(puts).toEqual([{ method: "cash", note: null }]));
    fireEvent.click(screen.getByRole("tab", { name: "אחר" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "פייבוקס" } });
    fireEvent.blur(screen.getByRole("textbox"));
    await waitFor(() => expect(puts.at(-1)).toEqual({ method: "other", note: "פייבוקס" }));
  });
  it("after it was paid: what was paid; a shift without pay says so", () => {
    const { rerender } = render(<MyPayCard pay={{ ...pay, paid: 200 }} link={15} payout={null} />);
    expect(screen.getByText("שולם ✓")).toBeTruthy();
    expect(screen.getByText("₪200")).toBeTruthy();
    rerender(<MyPayCard pay={{ ...pay, work: 0 }} link={0} payout={null} />);
    expect(screen.getByText("השכר על המשמרת עוד לא נקבע")).toBeTruthy();
  });
});
