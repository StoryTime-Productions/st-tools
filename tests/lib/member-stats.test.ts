import { describe, expect, it } from "vitest";
import { buildMemberStats, statsSeason, type StatsPeriod } from "@/lib/member-stats-core";

const hangout = (id: string, startSlot: string, goingIds: string[], driverIds: string[] = []) => ({
  id,
  title: id,
  startSlot,
  goingIds,
  driverIds,
});

const build = (period: StatsPeriod) =>
  buildMemberStats({
    userIds: ["a", "b"],
    period,
    today: "2026-12-25",
    hangouts: [
      hangout("old", "2026-09-01T18:00", ["a"]),
      hangout("recent", "2026-12-20T18:00", ["a", "b"], ["a"]),
      hangout("today", "2026-12-25T18:00", ["a"]),
      hangout("future", "2027-01-02T18:00", ["a"]),
    ],
    ideas: [
      { suggestedById: "b", title: "Skating", day: "2026-12-01" },
      { suggestedById: "b", title: "Corn maze", day: "2026-10-01" },
    ],
    boards: [
      { project: { id: "p1", title: "Zine" }, userIds: ["a", "a"] },
      { project: { id: "p1", title: "Zine" }, userIds: ["a"] },
      { project: { id: "p2", title: "Arcade" }, userIds: ["a"] },
    ],
  });

describe("statsSeason", () => {
  it("keeps one winter across the new year", () => {
    expect(statsSeason("2026-12-25")).toBe("Winter 2026-27");
    expect(statsSeason("2027-02-28")).toBe("Winter 2026-27");
    expect(statsSeason("2026-01-10")).toBe("Winter 2025-26");
    expect(statsSeason("2026-10-01")).toBe("Fall 2026");
  });
});

describe("buildMemberStats", () => {
  it("counts only hangouts before today, newest first, with who drove", () => {
    const { total, byUser } = build("all");
    expect(total).toBe(2);
    expect(byUser.get("a")!.attended.map((h) => h.id)).toEqual(["recent", "old"]);
    expect(byUser.get("a")!.drove).toBe(1);
    expect(byUser.get("b")!.attended).toHaveLength(1);
    expect(byUser.get("b")!.suggested.map((i) => i.title)).toEqual(["Skating", "Corn maze"]);
  });

  it("narrows hangouts and ideas to the current season, but not projects", () => {
    const { total, byUser } = build("season");
    expect(total).toBe(1);
    expect(byUser.get("b")!.suggested).toEqual([{ title: "Skating", day: "2026-12-01" }]);
    expect(byUser.get("a")!.projects).toEqual(["Arcade", "Zine"]);
    expect(byUser.get("b")!.projects).toEqual([]);
  });
});
