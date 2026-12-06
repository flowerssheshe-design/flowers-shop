import { describe, expect, it } from "vitest";
import { isValidSlug } from "./slug";
import { isOrderManager, ownLinkSlug } from "./own-link";

describe("an order manager's own link", () => {
  it("makes a short, clean slug from the id", () => {
    const id = "3f2a9c1e-0000-4000-8000-000000000000";
    const s = ownLinkSlug(id);
    // 0x3f2a9c = 4139676
    expect(s).toBe("lev-9676");
    expect(isValidSlug(s)).toBe(true);
    expect(ownLinkSlug(id, 1)).toBe("lev-6080"); // 0x1e0000 = 1966080
  });

  it("is for the order manager role (and the old marketing) only", () => {
    expect(isOrderManager({ role: "worker", roles: ["customer_manager"] })).toBe(true);
    expect(isOrderManager({ role: "marketing", roles: [] })).toBe(true);
    expect(isOrderManager({ role: "worker", roles: ["ops_manager"] })).toBe(false);
  });
});
