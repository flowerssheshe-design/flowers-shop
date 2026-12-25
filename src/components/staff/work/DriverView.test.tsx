import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

const data = (over: Partial<DriverData>): DriverData => ({
  friday: "2026-12-25",
  source: "supplier",
  lines: [{ product_id: "p", title: "זר", qty: 5, received_qty: null, picked_up: false } as DriverData["lines"][number]],
  products: [{ id: "p", title: "זר" }],
  stalls: [
    { id: "a", name: "פינתי", location: null, is_open: true },
    { id: "b", name: "צפונית", location: null, is_open: true },
  ],
  scheduled: {},
  distributedToday: {},
  marks: { ready: true, supplierChecked: false, collected: {} },
  ...over,
});
const title = () => screen.getByRole("heading").textContent;
const drop = { qty: {}, at: "2026-12-25T07:00:00Z", by: null };

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("DriverView jobs", () => {
  it("both jobs: folding opens at any time, before anything was checked or dropped, and back", () => {
    render(<DriverView data={data({ jobs: { drive: true, fold: true } })} reload={() => {}} />);
    expect(title()).toBe("מה הגיע מהספק");
    fireEvent.click(screen.getByRole("button", { name: "פירוק דוכנים" }));
    expect(title()).toBe("פירוק דוכנים");
    expect(screen.getAllByText("עוד פתוח")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "איסוף מהספק" }));
    expect(title()).toBe("מה הגיע מהספק");
  });

  it("both jobs: opens on folding once everything was dropped", () => {
    const marks = { ready: true, supplierChecked: true, collected: {} };
    render(<DriverView data={data({ jobs: { drive: true, fold: true }, marks, drops: { a: drop, b: drop } })} reload={() => {}} />);
    expect(title()).toBe("פירוק דוכנים");
  });

  it("one job: its page only, no switch", () => {
    render(<DriverView data={data({ jobs: { drive: true, fold: false } })} reload={() => {}} />);
    expect(title()).toBe("מה הגיע מהספק");
    expect(screen.queryByRole("button", { name: "פירוק דוכנים" })).toBeNull();
    cleanup();
    render(<DriverView data={data({ jobs: { drive: false, fold: true } })} reload={() => {}} />);
    expect(title()).toBe("פירוק דוכנים");
    expect(screen.queryByRole("button", { name: "איסוף מהספק" })).toBeNull();
  });
});
