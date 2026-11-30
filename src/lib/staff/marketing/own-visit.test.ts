// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signToken, STAFF_SESSION_COOKIE } from "@/lib/signed-token";
import { isOwnVisit } from "./own-visit";

function visit(url: string, cookie?: string) {
  return new Request(url, { method: "POST", headers: cookie ? { cookie } : {} });
}

describe("isOwnVisit", () => {
  beforeEach(() => {
    vi.stubEnv("STAFF_SESSION_SECRET", "s".repeat(48));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("counts a customer on the live site", () => {
    expect(isOwnVisit(visit("https://shop.example/api/track-visit"), "production")).toBe(false);
  });

  it("skips the local dev server", () => {
    expect(isOwnVisit(visit("https://shop.example/api/track-visit"), "development")).toBe(true);
    expect(isOwnVisit(visit("http://localhost:3000/api/track-visit"), "production")).toBe(true);
    expect(isOwnVisit(visit("http://127.0.0.1:3000/api/track-visit"), "production")).toBe(true);
  });

  it("skips a logged-in staff member", () => {
    const token = signToken({ k: "staff", eid: "e1", role: "owner", wt: [] }, 3600);
    const req = visit("https://shop.example/api/track-visit", `${STAFF_SESSION_COOKIE}=${token}`);
    expect(isOwnVisit(req, "production")).toBe(true);
  });

  it("still counts a visitor with a forged staff cookie", () => {
    const req = visit("https://shop.example/api/track-visit", `${STAFF_SESSION_COOKIE}=fake.value`);
    expect(isOwnVisit(req, "production")).toBe(false);
  });
});
