import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationView, ApplicationsResponse } from "@/lib/staff/join/applications";
import { JoinRequests } from "./JoinRequests";

vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const app = (id: string, over: Partial<ApplicationView> = {}): ApplicationView => ({
  id,
  full_name: `עובד ${id}`,
  phone: "0501234567",
  work_types: ["folder"],
  created_at: "2026-12-28T10:00:00Z",
  known: null,
  ...over,
});
let answer: ApplicationsResponse;
let post: { status: number; body: unknown };
const sent: { url: string; body: unknown }[] = [];

beforeEach(() => {
  sent.length = 0;
  post = { status: 200, body: { ok: true, result: "created" } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method) return new Response(JSON.stringify(answer));
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(post.body), { status: post.status });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("the owner's list of sign-ups", () => {
  it("one tap approves, with the jobs the owner left on", async () => {
    answer = { ready: true, applications: [app("1"), app("2")] };
    const onApproved = vi.fn();
    render(<JoinRequests onApproved={onApproved} />);
    fireEvent.click(await screen.findByRole("button", { name: /עובד 1/ }));
    tap("שליח");
    const approve = screen.getByRole("button", { name: "לאשר את עובד 1" });
    fireEvent.click(approve);
    fireEvent.click(approve);
    await waitFor(() => expect(onApproved).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([{ url: "/api/staff/applications/1", body: { action: "approve", work_types: ["folder", "courier"] } }]);
    expect(screen.getByText("עובד 1 ✓")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "לאשר את עובד 1" })).toBeNull();
    expect(screen.getByRole("link", { name: "וואטסאפ לעובד 1" }).getAttribute("href")).toContain(encodeURIComponent("/staff/login"));
  });
  it("declining asks first, and a failure leaves them in the list", async () => {
    answer = { ready: true, applications: [app("3")] };
    post = { status: 500, body: { error: "תקלה בשרת" } };
    render(<JoinRequests />);
    fireEvent.click(await screen.findByRole("button", { name: /עובד 3/ }));
    tap("לדחות את עובד 3");
    expect(sent).toHaveLength(0);
    tap("כן, לדחות");
    expect(await screen.findByText("תקלה בשרת")).toBeTruthy();
    post = { status: 200, body: { ok: true, result: "declined" } };
    tap("כן, לדחות");
    await waitFor(() => expect(screen.queryByText("עובד 3")).toBeNull());
    expect(sent.at(-1)?.body).toEqual({ action: "decline" });
  });
  it("says it when the phone is already someone's", async () => {
    answer = { ready: true, applications: [app("4", { known: { name: "דני", active: true, blocked: false } })] };
    render(<JoinRequests />);
    fireEvent.click(await screen.findByRole("button", { name: /עובד 4/ }));
    expect(screen.getByText("כבר בצוות")).toBeTruthy();
    expect(screen.getByText(/זה הטלפון של דני מהצוות/)).toBeTruthy();
  });
  it("before migration 064: one line, no link to share", async () => {
    answer = { ready: false, applications: [] };
    render(<JoinRequests />);
    expect(await screen.findByText(/064/)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
