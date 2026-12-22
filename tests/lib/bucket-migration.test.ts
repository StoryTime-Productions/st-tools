import { describe, expect, it } from "vitest";
import { itemStateForHangout, planItemMigration, type HangoutRow } from "@/lib/bucket-migration";

const stop = { durationMinutes: 120, arriveBy: null };
const hangout = (over: Partial<HangoutRow>): HangoutRow => ({
  id: "h1",
  title: "Bowling",
  status: "COLLECTING",
  startSlot: null,
  stops: [],
  hasItem: false,
  ...over,
});
const now = new Date("2026-12-01T12:00:00Z");

describe("itemStateForHangout", () => {
  it("maps each hangout state to an item status", () => {
    expect(itemStateForHangout(hangout({}), now)).toEqual({ status: "IN_PLAN", doneAt: null });
    expect(itemStateForHangout(hangout({ status: "CANCELLED" }), now)).toEqual({
      status: "TODO",
      doneAt: null,
    });
    const future = hangout({ status: "SCHEDULED", startSlot: "2026-12-20T19:00", stops: [stop] });
    expect(itemStateForHangout(future, now).status).toBe("IN_PLAN");
    const past = hangout({ status: "SCHEDULED", startSlot: "2026-10-03T19:30", stops: [stop] });
    expect(itemStateForHangout(past, now)).toEqual({
      status: "DONE",
      doneAt: new Date("2026-10-04T01:30:00Z"),
    });
  });
});

describe("planItemMigration", () => {
  const idea = (over: object) => ({
    id: "i",
    title: "Idea",
    details: null,
    proposerDiscordId: "d1",
    proposerName: "Bob",
    hangoutId: null,
    ...over,
  });
  const ideas = [
    idea({ id: "i1", title: "Axe throwing", details: "d" }),
    idea({ id: "i2", title: "Bowling night", proposerDiscordId: "dx", hangoutId: "h1" }),
    idea({ id: "i3", title: "Karaoke" }),
  ];
  const base = {
    usersByDiscordId: new Map([["d1", "u1"]]),
    existingTitles: new Set(["karaoke"]),
    now,
  };

  it("turns loose ideas into To do items and skips ones already migrated", () => {
    const out = planItemMigration({ ...base, ideas, hangouts: [] });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ kind: "idea-item", status: "TODO", suggestedById: "u1" });
    expect(out[1]).toMatchObject({ kind: "skip", title: "Karaoke" });
  });

  it("gives a hangout the title of its idea, and leaves linked hangouts alone", () => {
    const out = planItemMigration({
      ...base,
      ideas,
      hangouts: [hangout({}), hangout({ id: "h2", title: "Linked", hasItem: true })],
    }).filter((d) => d.kind === "hangout-item");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      title: "Bowling night",
      hangoutId: "h1",
      status: "IN_PLAN",
      suggestedById: null,
    });
  });

  it("uses the hangout title when there is no idea", () => {
    const out = planItemMigration({ ...base, ideas: [], hangouts: [hangout({ title: "Picnic" })] });
    expect(out[0]).toMatchObject({ title: "Picnic", notes: null, suggestedById: null });
  });
});
