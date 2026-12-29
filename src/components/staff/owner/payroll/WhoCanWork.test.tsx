import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Asker, WorkRequestsResponse } from "@/lib/staff/work/friday-requests";
import { WhoCanWork, useWorkRequests, type PlanPlace } from "./WhoCanWork";

const F = "2027-01-01";
const person = (id: string, over: Partial<Asker> = {}): Asker => ({ id, name: `עובד ${id}`, phone: "0501234567", jobs: ["stall_seller"], declined: false, placements: [], ...over });
const place = (key: string, label: string, employeeId: string | null = null): PlanPlace => ({ key, kind: "stall", label, employeeId, start: "09:00", end: "14:00" });

function Page({ places, onAssign = vi.fn(), readOnly }: { places: PlanPlace[]; onAssign?: (k: string, id: string) => void; readOnly?: boolean }) {
  return <WhoCanWork requests={useWorkRequests(F)} places={places} onAssign={onAssign} readOnly={readOnly} />;
}
function serve(people: Asker[], patchStatus = 200) {
  const patches: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return new Response(JSON.stringify({ ready: true, friday: F, people } satisfies WorkRequestsResponse));
      patches.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(patchStatus === 200 ? { ok: true } : { error: "תקלה" }), { status: patchStatus });
    }),
  );
  return patches;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("מי יכול השבוע", () => {
  it("whoever has a place in the plan on screen leaves the line", async () => {
    serve([person("a"), person("b")]);
    render(<Page places={[place("s1", "צפון", "a"), place("s2", "דרום")]} />);
    expect(await screen.findByText("אחד מחכה לתשובה")).toBeTruthy();
    expect(screen.queryByText("עובד a")).toBeNull();
    expect(screen.getByRole("button", { name: /עובד b.*מחכה/ })).toBeTruthy();
  });
  it("one tap puts them in an empty place", async () => {
    serve([person("b")]);
    const onAssign = vi.fn();
    render(<Page places={[place("s1", "צפון", "a"), place("s2", "דרום")]} onAssign={onAssign} />);
    fireEvent.click(await screen.findByRole("button", { name: /עובד b/ }));
    expect(screen.queryByRole("button", { name: "לשבץ: צפון" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "לשבץ: דרום" }));
    expect(onAssign).toHaveBeenCalledWith("s2", "b");
  });
  it("'not this time' shows at once, and goes back when it wasn't saved", async () => {
    const patches = serve([person("b")], 500);
    render(<Page places={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: /עובד b/ }));
    fireEvent.click(screen.getByRole("button", { name: "הפעם לא" }));
    expect(await screen.findByText("תקלה")).toBeTruthy();
    expect(patches).toEqual([{ friday: F, employee_id: "b", declined: true }]);
    expect(screen.getByText("מחכה")).toBeTruthy();
  });
  it("a closed week is only to look at", async () => {
    serve([person("b")]);
    render(<Page places={[place("s2", "דרום")]} readOnly />);
    fireEvent.click(await screen.findByRole("button", { name: /עובד b/ }));
    expect(screen.queryByRole("button", { name: /דרום|הפעם לא/ })).toBeNull();
    await waitFor(() => expect(screen.getByRole("link", { name: "להתקשר לעובד b" })).toBeTruthy());
  });
});
