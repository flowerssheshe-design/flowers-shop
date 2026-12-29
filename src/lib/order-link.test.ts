import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { orderLinkExpired, orderLinkToken, readOrderLinkToken } from "./order-link";
import { orderNumber } from "./order-number";

const ID = "3f2a9c10-1b2c-4d3e-8f4a-5b6c7d8e9f01";

describe("order link", () => {
  beforeEach(() => {
    vi.stubEnv("STAFF_SESSION_SECRET", "s".repeat(40));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("opens its own order only", () => {
    const t = orderLinkToken(ID)!;
    expect(t).toMatch(/^[A-Za-z0-9_-]{44}$/);
    expect(readOrderLinkToken(t)).toBe(ID);
    const other = orderLinkToken("3f2a9c10-1b2c-4d3e-8f4a-5b6c7d8e9f02")!;
    // Another order's id with this order's signature.
    expect(readOrderLinkToken(other.slice(0, 22) + t.slice(22))).toBeNull();
    for (const bad of ["", ID, t.slice(1), `${t}a`, null, undefined, "../../etc"]) expect(readOrderLinkToken(bad)).toBeNull();
  });
  it("another secret or no secret opens nothing", () => {
    const t = orderLinkToken(ID)!;
    vi.stubEnv("STAFF_SESSION_SECRET", "x".repeat(40));
    expect(readOrderLinkToken(t)).toBeNull();
    vi.stubEnv("STAFF_SESSION_SECRET", "");
    expect(readOrderLinkToken(t)).toBeNull();
    expect(orderLinkToken(ID)).toBeNull();
  });
  it("stops after 90 days", () => {
    const now = new Date("2026-12-27T10:00:00Z");
    expect(orderLinkExpired("2026-12-20T10:00:00Z", now)).toBe(false);
    expect(orderLinkExpired("2026-09-01T10:00:00Z", now)).toBe(true);
    expect(orderLinkExpired("", now)).toBe(true);
  });
  it("the order number is five digits and stays the same", () => {
    expect(orderNumber(ID)).toMatch(/^\d{5}$/);
    expect(orderNumber(ID)).toBe(orderNumber(ID));
  });
});
