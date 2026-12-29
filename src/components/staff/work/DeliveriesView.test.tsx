import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/staff/StaffShell", () => ({ StaffPageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
const toast = vi.fn();
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast }) }));

import { DeliveriesView } from "./DeliveriesView";

const stall = { id: "a", name: "דוכן מרכז", location: null, seller: { name: "נועה", phone: "0501111111" } };
const order = (id: string, name: string, over = {}) => ({
  id,
  customer_name: name,
  customer_phone: "0502222222",
  delivery_address: `רחוב ${id}`,
  items: [{ title: "ורדים", qty: 2 }],
  notes: null,
  greeting_note: null,
  delivered_at: null as string | null,
  take_from: stall,
  with_courier: false,
  ...over,
});
let orders: ReturnType<typeof order>[] = [];
let sent: { url: string; method: string; ids?: string[]; undo?: boolean }[] = [];
let fail = false;

beforeEach(() => {
  sent = [];
  fail = false;
  toast.mockClear();
  orders = [order("1", "דנה"), order("2", "אורי"), order("3", "תמר", { with_courier: true, notes: "קומה 2", greeting_note: "מזל טוב" })];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body, text: async () => JSON.stringify(body) });
    if (method === "GET")
      return json({ allowed: true, handoffReady: true, courier: { id: "c", name: "רועי" }, pending: orders.filter((o) => !o.delivered_at), delivered: orders.filter((o) => o.delivered_at) });
    if (fail) return json({ error: "אין חיבור" }, false);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    sent.push({ url, method, ...body });
    orders = orders.map((o) => {
      if (url.endsWith("/take")) return body.ids.includes(o.id) ? { ...o, with_courier: !body.undo } : o;
      return url.endsWith(`/${o.id}`) ? { ...o, delivered_at: method === "DELETE" ? null : "2027-01-01T10:00:00Z" } : o;
    });
    return json({ ok: true });
  });
});
afterEach(cleanup);

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const show = async () => {
  render(<DeliveriesView />);
  await settle();
};
const tap = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};

describe("the courier's page", () => {
  it("takes one with a tap, and 'ביטול' puts it back", async () => {
    await show();
    await tap("לקחתי: דנה");
    expect(sent.at(-1)).toMatchObject({ url: "/api/staff/deliveries/take", ids: ["1"] });
    expect(screen.queryByRole("button", { name: "לקחתי: דנה" })).toBeNull();
    await tap("ביטול");
    expect(sent.at(-1)).toMatchObject({ ids: ["1"], undo: true });
    expect(screen.getByRole("button", { name: "לקחתי: דנה" })).toBeInTheDocument();
  });

  it("takes everything of a stall at once", async () => {
    await show();
    await tap("לקחתי את כל ה-2");
    expect(sent.at(-1)).toMatchObject({ ids: ["1", "2"] });
    expect(screen.queryByText("לאסוף")).toBeNull();
  });

  it("the first delivery is open with all it needs; delivered, and taken back", async () => {
    await show();
    expect(screen.getByText("קומה 2")).toBeInTheDocument();
    expect(screen.getByText("מזל טוב")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ניווט אל תמר" })).toBeInTheDocument();
    await tap("מסרתי");
    expect(sent.at(-1)).toMatchObject({ url: "/api/staff/deliveries/3", method: "POST" });
    expect(screen.getByText("נמסרו 1 מתוך 3")).toBeInTheDocument();
    await tap("ביטול");
    expect(sent.at(-1)).toMatchObject({ method: "DELETE" });
    expect(screen.getByRole("button", { name: "מסרתי" })).toBeInTheDocument();
  });

  it("a failed tap says so and goes back", async () => {
    await show();
    fail = true;
    await tap("מסרתי");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
    expect(screen.getByRole("button", { name: "מסרתי" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ביטול" })).toBeNull();
  });
});
