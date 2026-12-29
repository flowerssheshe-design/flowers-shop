import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { orderLinkToken } from "@/lib/order-link";
import { claimOrder } from "./order-claim";

const ID = "11111111-2222-4333-8444-555555555555";

function fakeAdmin() {
  const calls: unknown[][] = [];
  const q = {
    update: (v: unknown) => (calls.push(["update", v]), q),
    eq: (...a: unknown[]) => (calls.push(["eq", ...a]), q),
    is: (...a: unknown[]) => (calls.push(["is", ...a]), Promise.resolve({ error: null })),
  };
  return { calls, admin: { from: () => q } as never };
}

describe("claimOrder", () => {
  beforeEach(() => {
    vi.stubEnv("STAFF_SESSION_SECRET", "s".repeat(40));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("joins only an order that belongs to nobody", async () => {
    const token = orderLinkToken(ID);
    expect(token).toBeTruthy();
    const { calls, admin } = fakeAdmin();
    await claimOrder(admin, "user", token);
    expect(calls).toEqual([["update", { user_id: "user" }], ["eq", "id", ID], ["is", "user_id", null]]);
  });

  it("does nothing for a changed or missing link", async () => {
    const { calls, admin } = fakeAdmin();
    const token = orderLinkToken(ID)!;
    await claimOrder(admin, "user", (token[0] === "A" ? "B" : "A") + token.slice(1));
    await claimOrder(admin, "user", null);
    expect(calls).toEqual([]);
  });
});
