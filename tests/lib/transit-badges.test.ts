import { describe, expect, it } from "vitest";
import { badgeText, legBadge, METRO_LINES } from "@/lib/transit-badges";

describe("legBadge", () => {
  it("recognises each metro line by number", () => {
    for (const line of Object.keys(METRO_LINES)) {
      expect(legBadge({ mode: "SUBWAY", agency: "STM", line })).toEqual({ kind: "metro", line });
    }
    expect(badgeText(legBadge({ mode: "SUBWAY", agency: "STM", line: "2" }))).toBe("Orange line");
  });

  it("recognises buses, the REM, commuter trains, Uber and walks", () => {
    expect(legBadge({ mode: "BUS", agency: "STM", line: "160" })).toEqual({
      kind: "bus",
      line: "160",
    });
    expect(legBadge({ mode: "TRAM", agency: "REM", line: "A1" })).toEqual({
      kind: "rem",
      line: "A1",
    });
    expect(legBadge({ mode: "RAIL", line: "Mont-Saint-Hilaire" })).toEqual({
      kind: "train",
      line: "Mont-Saint-Hilaire",
    });
    expect(legBadge({ mode: "CAR", agency: "Uber", line: "Uber" })).toEqual({ kind: "uber" });
    expect(legBadge({ mode: "WALK" })).toEqual({ kind: "walk" });
  });

  it("falls back to the plain line name for anything unexpected", () => {
    expect(legBadge({ mode: "SUBWAY", agency: "STM", line: "9" })).toEqual({
      kind: "other",
      text: "STM 9",
    });
    expect(legBadge({ mode: "FERRY" })).toEqual({ kind: "other", text: "ferry" });
    expect(badgeText({ kind: "bus", line: "80" })).toBe("Bus 80");
    expect(badgeText({ kind: "uber" })).toBe("Uber");
  });
});
