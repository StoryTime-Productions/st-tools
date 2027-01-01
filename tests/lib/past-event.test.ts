import { describe, expect, it, vi } from "vitest";
import { applyEventEdit, EventEditError, planEventEdit, type LoadedEvent } from "@/lib/past-event";

const MAYA = "11111111-1111-4111-8111-111111111111";
const PRIYA = "22222222-2222-4222-8222-222222222222";
const SAM = "33333333-3333-4333-8333-333333333333";
const names = new Map([
  [MAYA, "Maya"],
  [PRIYA, "Priya"],
  [SAM, "Sam"],
]);

const event = (over: Partial<LoadedEvent> = {}): LoadedEvent => ({
  id: "h1",
  title: "Movie night",
  description: "A film.",
  startSlot: "2026-12-18T17:00",
  stops: [
    { id: "s0", type: "COMMUTE", title: "Drive", position: 0, durationMinutes: 30 },
    { id: "s1", type: "LOCATION", title: "Old cinema", position: 1, durationMinutes: 60 },
  ],
  attendees: [
    { userId: MAYA, status: "GOING", commute: "Drove", user: { name: "Maya", email: "m@x.test" } },
    { userId: PRIYA, status: "GOING", commute: null, user: { name: null, email: "p@x.test" } },
  ],
  guests: [
    { id: "g1", name: "Reese", commute: null },
    { id: "g2", name: "Taylor", commute: "Rode with Maya" },
  ],
  ...over,
});

describe("planEventEdit", () => {
  it("plans nothing, and says so, for an empty edit or one that changes nothing", () => {
    expect(planEventEdit(event(), {}, names).empty).toBe(true);
    const same = planEventEdit(
      event(),
      {
        title: " Movie night ",
        description: "A film.",
        place: "Old cinema",
        startTime: "17:00",
        minutes: 60,
        members: [{ userId: MAYA }, { userId: PRIYA }],
        guests: [{ name: "reese" }, { name: "Taylor" }],
      },
      names
    );
    expect(same.empty).toBe(true);
    expect(same.before).toEqual({});
  });

  it("renames, redescribes and clears the description, telling the timeline before and after", () => {
    const plan = planEventEdit(event(), { title: "Avengers night", description: "  " }, names);
    expect(plan.hangout).toEqual({ title: "Avengers night", description: null });
    expect(plan.before).toEqual({ title: "Movie night", description: "A film." });
    expect(plan.after).toEqual({ title: "Avengers night", description: "" });
  });

  it("renames the main place (not the commute) and drops its old address", () => {
    const plan = planEventEdit(event(), { place: "Cinema Deluxe" }, names);
    expect(plan.stop).toEqual({
      kind: "update",
      id: "s1",
      data: { title: "Cinema Deluxe", address: null },
    });
    expect(plan.before.place).toBe("Old cinema");
  });

  it("changes the length, and the place and length together", () => {
    expect(planEventEdit(event(), { minutes: 155 }, names).stop).toEqual({
      kind: "update",
      id: "s1",
      data: { durationMinutes: 155 },
    });
    const both = planEventEdit(event(), { place: "Cinema Deluxe", minutes: 155 }, names);
    expect(both.stop).toMatchObject({
      kind: "update",
      data: { title: "Cinema Deluxe", durationMinutes: 155 },
    });
    expect(both.after.length).toBe("2 h 35 min");
  });

  it("adds the place as a stop after the existing ones, with the length when given", () => {
    const bare = event({
      stops: [{ id: "s0", type: "COMMUTE", title: "Walk", position: 4, durationMinutes: 5 }],
    });
    expect(planEventEdit(bare, { place: "Cinema", minutes: 90 }, names).stop).toEqual({
      kind: "create",
      data: { position: 5, type: "LOCATION", title: "Cinema", durationMinutes: 90 },
    });
    expect(planEventEdit(bare, { place: "Cinema" }, names).stop).toMatchObject({
      data: { durationMinutes: 60 },
    });
    expect(() => planEventEdit(bare, { minutes: 90 }, names)).toThrow(
      "Add a place before giving a length."
    );
  });

  it("moves the start to a new clock time on the same day", () => {
    const plan = planEventEdit(event(), { startTime: "21:25" }, names);
    expect(plan.hangout.startSlot).toBe("2026-12-18T21:25");
    expect(plan.before.start).toBe("17:00");
    expect(plan.after.start).toBe("21:25");
  });

  it("refuses a bad clock time, and a time on an event with no date", () => {
    for (const bad of ["9:25 PM", "25:00", "21:60", ""]) {
      expect(() => planEventEdit(event(), { startTime: bad }, names)).toThrow(EventEditError);
    }
    expect(() => planEventEdit(event({ startSlot: null }), { startTime: "21:25" }, names)).toThrow(
      "no date"
    );
  });

  it("sets who came: new members Going, a note on one that stays, the rest Not going", () => {
    const plan = planEventEdit(
      event(),
      {
        members: [
          { userId: MAYA, note: "Drove; picked up four" },
          { userId: SAM, note: " Rode " },
        ],
      },
      names
    );
    expect(plan.members).toEqual([
      { userId: MAYA, note: "Drove; picked up four" },
      { userId: SAM, note: "Rode" },
    ]);
    expect(plan.leaving).toEqual([PRIYA]);
    expect(plan.before.with).toBe("Maya, p@x.test");
    expect(plan.after.with).toBe("Maya, Sam");
    expect(plan.after.gettingThere).toContain("Maya: Drove; picked up four");
  });

  it("leaves a member's note alone when none is given, and clears it with a blank one", () => {
    const keep = planEventEdit(event(), { members: [{ userId: MAYA }, { userId: PRIYA }] }, names);
    expect(keep.members).toEqual([]);
    const clear = planEventEdit(
      event(),
      { members: [{ userId: MAYA, note: " " }, { userId: PRIYA }] },
      names
    );
    expect(clear.members).toEqual([{ userId: MAYA, note: null }]);
  });

  it("brings a member who was Not going back to Going", () => {
    const away = event({
      attendees: [
        {
          userId: MAYA,
          status: "NOT_GOING",
          commute: null,
          user: { name: "Maya", email: "m@x.test" },
        },
      ],
    });
    const back = { userId: MAYA, note: "Walked" };
    expect(planEventEdit(away, { members: [back] }, names).members).toEqual([back]);
  });

  it("refuses to add someone without a car or a note", () => {
    const away = event({ attendees: [], guests: [] });
    expect(() => planEventEdit(away, { members: [{ userId: MAYA }] }, names)).toThrow(/pick a car/);
    expect(() => planEventEdit(away, { guests: [{ name: "Jamie" }] }, names)).toThrow(/pick a car/);
    expect(() =>
      planEventEdit(away, { guests: [{ name: "Jamie", carId: "nope" }] }, names)
    ).toThrow("That car isn't on this hangout.");

    const riding = { ...away, cars: [{ id: "c1", driverId: SAM }] };
    const plan = planEventEdit(
      riding,
      { members: [{ userId: SAM }], guests: [{ name: "Jamie", carId: "c1" }] },
      names
    );
    expect(plan.guestsToAdd).toEqual([{ name: "Jamie", commute: null, carId: "c1" }]);
  });

  it("matches guests by name ignoring case: keeps, updates a note, drops and adds", () => {
    const plan = planEventEdit(
      event(),
      {
        guests: [
          { name: "REESE", note: "Rode with Maya" },
          { name: "Jamie", note: "Walked" },
          { name: "jamie" },
        ],
      },
      names
    );
    expect(plan.guestsToUpdate).toEqual([{ id: "g1", commute: "Rode with Maya" }]);
    expect(plan.guestsToAdd).toEqual([{ name: "Jamie", commute: "Walked" }]);
    expect(plan.guestsToDrop).toEqual(["g2"]);
    expect(plan.before.guests).toBe("Reese, Taylor");
    expect(plan.after.guests).toBe("REESE, Jamie");
  });

  it("does not touch guests or members when they are not given", () => {
    const plan = planEventEdit(event(), { title: "New name" }, names);
    expect(plan.members).toEqual([]);
    expect(plan.leaving).toEqual([]);
    expect(plan.guestsToDrop).toEqual([]);
  });
});

describe("applyEventEdit", () => {
  const tx = () => ({
    hangout: { update: vi.fn() },
    hangoutStop: { update: vi.fn(), create: vi.fn() },
    hangoutAttendee: { upsert: vi.fn(), updateMany: vi.fn() },
    hangoutGuest: { deleteMany: vi.fn(), update: vi.fn(), createMany: vi.fn() },
  });

  it("writes exactly what the plan says", async () => {
    const db = tx();
    const plan = planEventEdit(
      event(),
      {
        title: "Avengers night",
        place: "Cinema Deluxe",
        minutes: 155,
        startTime: "21:25",
        members: [
          { userId: MAYA, note: "Drove, picked up four" },
          { userId: SAM, note: "Walked" },
        ],
        guests: [
          { name: "Reese", note: "Rode" },
          { name: "Jamie", note: "Walked" },
        ],
      },
      names
    );
    await applyEventEdit(db as never, "h1", plan);

    expect(db.hangout.update).toHaveBeenCalledWith({
      where: { id: "h1" },
      data: { title: "Avengers night", startSlot: "2026-12-18T21:25" },
    });
    expect(db.hangoutStop.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { title: "Cinema Deluxe", address: null, durationMinutes: 155 },
    });
    expect(db.hangoutAttendee.upsert).toHaveBeenCalledWith({
      where: { hangoutId_userId: { hangoutId: "h1", userId: MAYA } },
      create: { hangoutId: "h1", userId: MAYA, status: "GOING", commute: "Drove, picked up four" },
      update: { status: "GOING", commute: "Drove, picked up four" },
    });
    expect(db.hangoutAttendee.upsert).toHaveBeenCalledWith({
      where: { hangoutId_userId: { hangoutId: "h1", userId: SAM } },
      create: { hangoutId: "h1", userId: SAM, status: "GOING", commute: "Walked" },
      update: { status: "GOING", commute: "Walked" },
    });
    expect(db.hangoutAttendee.updateMany).toHaveBeenCalledWith({
      where: { hangoutId: "h1", userId: { in: [PRIYA] } },
      data: { status: "NOT_GOING" },
    });
    expect(db.hangoutGuest.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["g2"] } } });
    expect(db.hangoutGuest.update).toHaveBeenCalledWith({
      where: { id: "g1" },
      data: { commute: "Rode" },
    });
    expect(db.hangoutGuest.createMany).toHaveBeenCalledWith({
      data: [{ hangoutId: "h1", name: "Jamie", commute: "Walked" }],
    });
  });

  it("creates a missing place stop, and does nothing at all for an empty plan", async () => {
    const bare = event({ stops: [] });
    const db = tx();
    await applyEventEdit(db as never, "h1", planEventEdit(bare, { place: "Cinema" }, names));
    expect(db.hangoutStop.create).toHaveBeenCalledWith({
      data: {
        hangoutId: "h1",
        position: 0,
        type: "LOCATION",
        title: "Cinema",
        durationMinutes: 60,
      },
    });

    const quiet = tx();
    await applyEventEdit(quiet as never, "h1", planEventEdit(event(), {}, names));
    for (const model of Object.values(quiet)) {
      for (const fn of Object.values(model)) expect(fn).not.toHaveBeenCalled();
    }
  });
});
