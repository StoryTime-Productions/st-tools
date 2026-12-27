import { describe, expect, it } from "vitest";
import {
  formatDeadline,
  formatQuarter,
  formatQuarterRange,
  groupByInitiative,
  groupByQuarter,
  formatDueLabel,
  isPastDue,
  projectInitials,
  quarterOptions,
  quartersBetween,
  sortByLatestEnd,
  sortBySoonestEnd,
} from "@/lib/hub-format";

function project(
  title: string,
  startQuarter: string | null,
  endQuarter: string | null,
  initiativeName: string | null = null
) {
  return { title, startQuarter, endQuarter, initiativeName };
}

describe("hub format helpers", () => {
  it("formats quarters and ranges", () => {
    expect(formatQuarter("2026-Q3")).toBe("Q3 2026");
    expect(formatQuarterRange(null, null)).toBeNull();
    expect(formatQuarterRange("2026-Q3", null)).toBe("Q3 2026");
    expect(formatQuarterRange("2026-Q3", "2026-Q3")).toBe("Q3 2026");
    expect(formatQuarterRange("2026-Q3", "2027-Q1")).toBe("Q3 2026 – Q1 2027");
  });

  it("lists quarters from last year to two years ahead", () => {
    const options = quarterOptions(new Date("2026-09-27T00:00:00Z"));
    expect(options).toHaveLength(16);
    expect(options[0]).toBe("2025-Q1");
    expect(options.at(-1)).toBe("2028-Q4");
  });

  it("builds initials from the first two words", () => {
    expect(projectInitials("St-tools")).toBe("S");
    expect(projectInitials("  canadian winters machinima ")).toBe("CW");
    expect(projectInitials("")).toBe("");
  });

  it("lists every quarter in a range, across years", () => {
    expect(quartersBetween("2026-Q3", "2027-Q1")).toEqual(["2026-Q3", "2026-Q4", "2027-Q1"]);
    expect(quartersBetween("2026-Q2", "2026-Q2")).toEqual(["2026-Q2"]);
  });

  it("sorts by soonest end quarter with undated projects last", () => {
    const sorted = sortBySoonestEnd([
      project("Undated", null, null),
      project("Late", "2026-Q1", "2027-Q1"),
      project("Beta", "2026-Q3", "2026-Q3"),
      project("Alpha", "2026-Q2", "2026-Q3"),
    ]);
    expect(sorted.map((p) => p.title)).toEqual(["Alpha", "Beta", "Late", "Undated"]);
  });

  it("groups by every quarter spanned, then undated", () => {
    const groups = groupByQuarter([
      project("Span", "2026-Q3", "2026-Q4"),
      project("One", "2026-Q4", null),
      project("None", null, null),
    ]);
    expect(groups.map((g) => [g.label, g.projects.map((p) => p.title)])).toEqual([
      ["Q3 2026", ["Span"]],
      ["Q4 2026", ["Span", "One"]],
      ["No quarter", ["None"]],
    ]);
    expect(groupByQuarter([project("Dated", "2026-Q1", "2026-Q1")]).map((g) => g.label)).toEqual([
      "Q1 2026",
    ]);
  });

  it("groups by initiative alphabetically with no initiative last", () => {
    const groups = groupByInitiative([
      project("A", null, null),
      project("B", null, null, "YouTube"),
      project("C", null, null, "Game Dev"),
      project("D", null, null, "YouTube"),
    ]);
    expect(groups.map((g) => [g.label, g.projects.map((p) => p.title)])).toEqual([
      ["Game Dev", ["C"]],
      ["YouTube", ["B", "D"]],
      ["No initiative", ["A"]],
    ]);
  });
});

describe("isPastDue", () => {
  const now = new Date("2026-10-30T15:00:00Z");

  it("treats earlier days as past due and today or later as not", () => {
    expect(isPastDue(new Date("2026-10-29T16:00:00Z"), now)).toBe(true);
    expect(isPastDue(new Date("2026-10-30T00:00:00Z"), now)).toBe(false);
    expect(isPastDue(new Date("2026-11-02T00:00:00Z"), now)).toBe(false);
  });

  it("defaults to the current time", () => {
    expect(isPastDue(new Date("2000-01-01T00:00:00Z"))).toBe(true);
  });
});

describe("formatDueLabel", () => {
  const now = new Date("2026-10-30T15:00:00Z");

  it("labels upcoming and past due days", () => {
    expect(formatDueLabel("2026-11-03", now)).toBe("Due Nov 3");
    expect(formatDueLabel("2026-10-30", now)).toBe("Due Oct 30");
    expect(formatDueLabel("2026-10-03T00:00:00.000Z", now)).toBe("Overdue · Oct 3");
  });
});

describe("formatDeadline", () => {
  it("shows an instant in Toronto time", () => {
    // 14:45 UTC on Oct 12 is 10:45 AM in Toronto (EDT)
    expect(formatDeadline(new Date("2026-10-12T14:45:00Z"))).toBe("Oct 12, 10:45 AM");
  });

  it("accepts an ISO string and follows daylight saving", () => {
    // 14:45 UTC on Dec 12 is 9:45 AM in Toronto (EST)
    expect(formatDeadline("2026-12-12T14:45:00Z")).toBe("Dec 12, 9:45 AM");
  });
});

describe("past ordering", () => {
  const item = (title: string, quarter: string | null, date: string | null = null) => ({
    title,
    startQuarter: quarter,
    endQuarter: quarter,
    initiativeName: null,
    date,
  });
  const items = [
    item("undated", null),
    item("older", "2026-Q1", "2026-02-01T18:00"),
    item("early", "2026-Q3", "2026-07-02T18:00"),
    item("late", "2026-Q3", "2026-09-20T18:00"),
  ];
  const titles = (list: { title: string }[]) => list.map((entry) => entry.title);

  it("lists the newest first and undated last, in every view", () => {
    expect(titles(sortByLatestEnd(items))).toEqual(["late", "early", "older", "undated"]);
    const quarters = groupByQuarter(items, "No date", { newestFirst: true });
    expect(quarters.map((group) => titles(group.projects))).toEqual([
      ["late", "early"],
      ["older"],
      ["undated"],
    ]);
    const [group] = groupByInitiative(items, { newestFirst: true });
    expect(titles(group.projects)).toEqual(["late", "early", "older", "undated"]);
  });
});
