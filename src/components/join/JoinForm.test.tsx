import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JoinForm } from "./JoinForm";

const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

function firstStep() {
  type("שם מלא", "נועה לוי");
  type("טלפון נייד", "050-1234567");
  tap(/מכירה בדוכן/);
  tap("להמשיך");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the sign-up form", () => {
  it("says what is missing and stays on the step", () => {
    render(<JoinForm />);
    tap("להמשיך");
    expect(screen.getByLabelText("שם מלא")).toHaveAttribute("aria-invalid", "true");
    expect(document.activeElement).toBe(screen.getByLabelText("שם מלא"));
    expect(screen.queryByLabelText("הקוד שלי")).toBeNull();
  });
  it("sends once, and a failure keeps everything that was typed", async () => {
    vi.stubGlobal("scrollTo", vi.fn());
    const fetch = vi.fn().mockImplementationOnce(() => reply(500, { error: "תקלה" })).mockImplementation(() => reply(200, { ok: true }));
    vi.stubGlobal("fetch", fetch);
    render(<JoinForm />);
    firstStep();
    expect(document.activeElement).toBe(screen.getByLabelText("הקוד שלי"));
    type("הקוד שלי", "48 12");
    type("אותו קוד שוב", "4813");
    tap("להירשם");
    expect(fetch).not.toHaveBeenCalled();
    type("אותו קוד שוב", "4812");
    tap("להירשם");
    tap(/להירשם|שולח/);
    expect(await screen.findByText("תקלה")).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("הקוד שלי")).toHaveValue("4812");
    tap("חזרה לפרטים");
    expect(screen.getByLabelText("שם מלא")).toHaveValue("נועה לוי");
    tap("להמשיך");
    tap("להירשם");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("קיבלנו, תודה!"));
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      full_name: "נועה לוי",
      phone: "050-1234567",
      work_types: ["stall_seller"],
      pin: "4812",
      pin_confirm: "4812",
      website: "",
    });
  });
});
