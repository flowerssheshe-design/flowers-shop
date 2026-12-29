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
  it("a plain worker without a job yet sees their own page", () => {
    const g = guideFor({ role: "worker", work_types: [] });
    expect(g.map((x) => x.key)).toEqual(["all"]);
    expect(g[0].topics[0].title).toBe("אני יכול לעבוד בשישי");
  });
  it("only the owner reads how pay is set", () => {
    expect(guideFor({ role: "ops_manager", work_types: ["stall_seller"] }).map((x) => x.key)).not.toContain("owner");
  });
  it("nothing from the old way of working is left", () => {
    const text = JSON.stringify(GUIDE);
    for (const old of ["העברתי", "מאשר הזמנות", "שיבוץ עובדים", "הורדתי", "סגירת שישי"]) expect(text).not.toContain(old);
  });
});
