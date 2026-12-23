import { describe, expect, it } from "vitest";
import {
  backfillNotes,
  backfillSlot,
  matchPeople,
  parseAliases,
  parseEventFolder,
  parseDescription,
  seasonOf,
} from "@/lib/bucket-list-backfill";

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
    expect(backfillNotes("Parc X", ["Ann"], "Rained")).toBe("Where: Parc X\nWith: Ann\nRained");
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

describe("matchPeople", () => {
  const users = [
    { id: "u1", name: "Denmar Patel" },
    { id: "u2", name: "Tracey" },
    { id: "u3", name: "Sam" },
    { id: "u4", name: "sam" },
    { id: "u5", name: null },
  ];

  it("matches a member by display name, ignoring case and extra spaces", () => {
    expect(matchPeople(["denmar  patel", "TRACEY"], users)).toEqual([
      { name: "denmar  patel", userId: "u1", userName: "Denmar Patel", ambiguous: false },
      { name: "TRACEY", userId: "u2", userName: "Tracey", ambiguous: false },
    ]);
  });

  it("never guesses: a partial name, an unknown name or two members with the name stay guests", () => {
    expect(matchPeople(["Denmar", "Nobody", "Sam"], users)).toEqual([
      { name: "Denmar", userId: null, userName: null, ambiguous: false },
      { name: "Nobody", userId: null, userName: null, ambiguous: false },
      { name: "Sam", userId: null, userName: null, ambiguous: true },
    ]);
  });
});

describe("parseAliases", () => {
  it("reads Name=email pairs, ignoring case and extra spaces", () => {
    const aliases = parseAliases(["  Maya Q =Maya@Example.test", "Priya=priya@example.test"]);
    expect(aliases.get("maya q")).toBe("maya@example.test");
    expect(aliases.get("priya")).toBe("priya@example.test");
    expect(parseAliases([]).size).toBe(0);
  });

  it("refuses a value that is not a name and an email", () => {
    for (const bad of ["Maya", "=maya@example.test", "Maya=nope", "Maya="]) {
      expect(() => parseAliases([bad])).toThrow(/Name=member email/);
    }
  });
});

describe("matchPeople with aliases", () => {
  const users = [
    { id: "u1", name: "mj_handle", email: "maya@example.test" },
    { id: "u2", name: null, email: "priya@example.test" },
    { id: "u3", name: "Sam", email: "sam1@example.test" },
    { id: "u4", name: "sam", email: "sam2@example.test" },
  ];
  const aliases = parseAliases(["Maya=maya@example.test", "Priya=PRIYA@example.test"]);

  it("sends a name to the member whose email it is aliased to, flagged as such", () => {
    expect(matchPeople(["maya", "Priya"], users, aliases)).toEqual([
      { name: "maya", userId: "u1", userName: "mj_handle", ambiguous: false, viaAlias: true },
      {
        name: "Priya",
        userId: "u2",
        userName: "priya@example.test",
        ambiguous: false,
        viaAlias: true,
      },
    ]);
  });

  it("lets an alias settle a name two members share, and leaves other names as before", () => {
    const pick = parseAliases(["Sam=sam2@example.test"]);
    expect(matchPeople(["Sam"], users, pick)[0]).toMatchObject({ userId: "u4", viaAlias: true });
    expect(matchPeople(["Sam", "Nobody"], users)).toEqual([
      { name: "Sam", userId: null, userName: null, ambiguous: true },
      { name: "Nobody", userId: null, userName: null, ambiguous: false },
    ]);
  });

  it("falls back to the plain name match when the aliased email is not a member", () => {
    const stray = parseAliases(["Sam=ghost@example.test"]);
    expect(matchPeople(["Sam"], users, stray)).toEqual([
      { name: "Sam", userId: null, userName: null, ambiguous: true },
    ]);
  });
});

describe("backfillSlot", () => {
  it("is the event day at noon in Toronto", () => {
    expect(backfillSlot(new Date("2026-03-08T12:00:00Z"))).toBe("2026-03-08T12:00");
    expect(backfillSlot(new Date("2026-07-04T03:00:00Z"))).toBe("2026-07-03T12:00");
  });
});
