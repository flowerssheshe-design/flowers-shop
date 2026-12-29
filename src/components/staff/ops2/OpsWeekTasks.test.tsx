import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/components/staff/StaffShell", () => ({ StaffPageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { OpsWeekTasks } from "./OpsWeekTasks";

const task = (id: string, title: string, over = {}) => ({ id, title, every: true, greetings: false, equipment: false, done: null as null | { at: string; by: string }, ...over });
let tasks: ReturnType<typeof task>[] = [];
let sent: unknown[] = [];

beforeEach(() => {
  window.localStorage.clear();
  sent = [];
  tasks = [task("e", "לוודא שיש ציוד לכל הדוכנים", { equipment: true }), task("g", "להכין את הברכות", { greetings: true })];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit = {}) => {
    if (init.method === "PATCH") {
      const b = JSON.parse(String(init.body));
      sent.push(b);
      tasks = tasks.map((t) => (t.id === b.id ? { ...t, done: b.done ? { at: "2026-12-30T10:00:00Z", by: "שובי" } : null } : t));
    }
    const body = { ready: true, week: "2026-12-27", tasks, greetings: [{ id: "1", name: "דנה", text: "מזל טוב" }], equipment: { items: ["גזיבו", "כיסא"], stalls: ["צפון", "מרכז"] } };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  });
});
afterEach(cleanup);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

it("the equipment is listed item by item, and the last one finishes the task", async () => {
  render(<OpsWeekTasks />);
  await settle();
  expect(screen.getByText(/לכל אחד מ-2 הדוכנים/)).toHaveTextContent("צפון, מרכז");
  fireEvent.click(screen.getByRole("button", { name: "יש גזיבו" }));
  await settle();
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "יש כיסא" }));
  await settle();
  expect(sent).toEqual([{ id: "e", week: "2026-12-27", done: true }]);
  expect(screen.getByText("1 מתוך 2 מוכנים")).toBeInTheDocument();
  // A second tap takes it back.
  fireEvent.click(screen.getByRole("button", { name: /^סיימתי: לוודא/ }));
  await settle();
  expect(sent.at(-1)).toMatchObject({ id: "e", done: false });
});

it("what to write on the cards opens with a tap", async () => {
  render(<OpsWeekTasks />);
  await settle();
  expect(screen.queryByText("מזל טוב")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^מה לכתוב/ }));
  expect(screen.getByText("מזל טוב")).toBeInTheDocument();
});
