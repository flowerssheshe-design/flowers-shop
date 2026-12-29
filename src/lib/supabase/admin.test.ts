import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("noStoreFetch", () => {
  it("reads after a write are never answered from the render's memory", async () => {
    // The test setup replaces this module everywhere else.
    const { noStoreFetch } = await vi.importActual<typeof import("./admin")>("./admin");
    const seen: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_u: unknown, init: RequestInit) => {
      seen.push(init);
      return new Response("[]");
    });
    await noStoreFetch("https://x.test/a");
    await noStoreFetch("https://x.test/a", { method: "POST" });
    await noStoreFetch("https://x.test/a");
    expect(seen[0].signal).toBeUndefined();
    expect(seen[2].signal).toBeTruthy();
    expect(seen.every((i) => i.cache === "no-store")).toBe(true);
  });
});
