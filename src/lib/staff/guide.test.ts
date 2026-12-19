import { describe, expect, it } from "vitest";
import { GUIDE, guideFor } from "./guide";

describe("staff guide", () => {
  it("a seller sees selling and the common topics only", () => {
    expect(guideFor({ role: "worker", work_types: ["stall_seller"] }).map((g) => g.key)).toEqual(["seller", "all"]);
  });
  it("a driver who also folds sees both, in the owner's words", () => {
    const g = guideFor({ role: "worker", work_types: ["supply_runner", "folder"] });
    expect(g.map((x) => x.label)).toEqual(["איסוף מהספק", "מקפל דוכנים", "לכולם"]);
  });
  it("the owner sees every job", () => {
    expect(guideFor({ role: "owner", work_types: [] })).toHaveLength(GUIDE.length);
  });
});
