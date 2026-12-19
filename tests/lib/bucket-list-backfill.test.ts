import { describe, expect, it } from "vitest";
import { backfillNotes, parseEventFolder, parseDescription, seasonOf } from "@/lib/bucket-list-backfill";

describe("parseEventFolder", () => {
  it("reads the standard name: date first, then title and optional place", () => {
    const event = parseEventFolder("2026-03-08 Dinner @ Jack Astor's Dorval");
    expect(event.title).toBe("Dinner");
    expect(event.place).toBe("Jack Astor's Dorval");
    expect(event.date?.toISOString()).toBe("2026-03-08T12:00:00.000Z");
    expect(parseEventFolder("2021-06-06 Picnic")).toMatchObject({ title: "Picnic", place: null });
  });

  it("refuses an impossible standard date", () => {
    expect(parseEventFolder("2021-02-31 Picnic")).toMatchObject({
      title: "2021-02-31 Picnic",
      date: null,
    });
    expect(parseEventFolder("2021-13-01 Picnic").date).toBeNull();
  });

  it("reads title, place and date from an album name", () => {
    const event = parseEventFolder("Dinner @ Jack Astor's Dorval - 8th of March 2026");
    expect(event.title).toBe("Dinner");
    expect(event.place).toBe("Jack Astor's Dorval");
    expect(event.date?.toISOString()).toBe("2026-03-08T12:00:00.000Z");
  });

  it("accepts every ordinal suffix and a missing one", () => {
    expect(parseEventFolder("A @ B - 1st of May 2021").date?.getUTCDate()).toBe(1);
    expect(parseEventFolder("A @ B - 2nd of May 2021").date?.getUTCDate()).toBe(2);
    expect(parseEventFolder("A @ B - 3rd of May 2021").date?.getUTCDate()).toBe(3);
    expect(parseEventFolder("A @ B - 31 of May 2021").date?.getUTCDate()).toBe(31);
  });

  it("works without a place", () => {
    const event = parseEventFolder("Movie night - 4th of August 2021");
    expect(event).toMatchObject({ title: "Movie night", place: null });
    expect(event.date?.getUTCMonth()).toBe(7);
  });

  it("keeps a name in any other shape as the title", () => {
    expect(parseEventFolder("  Server   Related Items ")).toEqual({
      title: "Server Related Items",
      place: null,
      date: null,
    });
  });

  it("refuses an unknown month and a day the month does not have", () => {
    expect(parseEventFolder("A @ B - 6th of Smarch 2021").date).toBeNull();
    expect(parseEventFolder("A @ B - 31st of February 2021")).toMatchObject({
      title: "A @ B - 31st of February 2021",
      date: null,
    });
  });
});

describe("seasonOf", () => {
  it.each([
    ["2026-03-08", "SPRING"],
    ["2021-06-06", "SUMMER"],
    ["2021-10-31", "FALL"],
    ["2021-12-25", "WINTER"],
    ["2022-02-14", "WINTER"],
  ])("%s is %s", (day, season) => {
    expect(seasonOf(new Date(`${day}T12:00:00Z`))).toEqual({
      season,
      seasonYear: Number(day.slice(0, 4)),
    });
  });
});

describe("backfillNotes", () => {
  it("lists where and who", () => {
    expect(backfillNotes("Parc X", ["Ann", "Bo"])).toBe("Where: Parc X\nWith: Ann, Bo");
  });
  it("leaves out what is unknown", () => {
    expect(backfillNotes("Parc X", [])).toBe("Where: Parc X");
    expect(backfillNotes(null, ["Ann"])).toBe("With: Ann");
    expect(backfillNotes(null, [])).toBeNull();
    expect(backfillNotes(null, [], "Rained")).toBe("Rained");
    expect(backfillNotes("Parc X", ["Ann"], "Rained")).toBe(
      "Where: Parc X\nWith: Ann\nRained"
    );
  });
});

describe("parseDescription", () => {
  it("reads the With and Notes lines in any order", () => {
    expect(parseDescription("Notes: Rained, went anyway\nWith: Ann,  Bo, ")).toEqual({
      people: ["Ann", "Bo"],
      note: "Rained, went anyway",
    });
    expect(parseDescription("with: Ann")).toEqual({ people: ["Ann"], note: null });
  });
  it("ignores the template's help lines and empty fields", () => {
    expect(parseDescription("# Fill in\nWith:\nNotes:   \n")).toEqual({ people: [], note: null });
  });
  it("is empty without text", () => {
    expect(parseDescription(null)).toEqual({ people: [], note: null });
    expect(parseDescription(undefined)).toEqual({ people: [], note: null });
  });
});
