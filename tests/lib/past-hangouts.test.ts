import { beforeEach, describe, expect, it, vi } from "vitest";

const members = [
  { id: "u-admin", name: "Alex Admin", email: "n@x.test", discordId: "111111111111111111" },
  { id: "u-member", name: "Sam Member", email: "s@x.test", discordId: null },
  { id: "u-sam1", name: "Jo Park", email: "sam1@x.test", discordId: null },
  { id: "u-sam2", name: "jo  park", email: "sam2@x.test", discordId: null },
];

const caller = { tokenId: "t1", tokenName: "Claude", userId: "u-admin" };

const base = {
  title: "Bowling night",
  startSlot: "2026-12-12T19:00",
  stops: [
    { type: "COMMUTE", title: "Drive", durationMinutes: 30 },
    { type: "LOCATION", title: "Pins & Co", address: "1 Main St", durationMinutes: 120 },
  ],
  attendees: [
    { person: "Alex Admin", commute: "Drove" },
    { person: "sam member", commute: "Rode with Alex" },
  ],
  guests: [
    {
      name: "Guest One",
      plusOneOf: "Sam Member",
      commute: "Rode with Alex",
      rodeWith: "Alex Admin",
    },
  ],
  cars: [{ driver: "Alex Admin", seats: 4, riders: ["Sam Member"] }],
  costs: [{ title: "Lanes", amountCents: 6001, paidBy: "Alex Admin" }],
};

async function load() {
  vi.resetModules();
  vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
  const tx = {
    bucketItem: {
      create: vi.fn().mockResolvedValue({ id: "item1" }),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    hangout: {
      create: vi.fn().mockResolvedValue({ id: "h1" }),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    hangoutStop: { createMany: vi.fn(), deleteMany: vi.fn() },
    hangoutAttendee: { createMany: vi.fn(), deleteMany: vi.fn() },
    hangoutGuest: { createMany: vi.fn(), deleteMany: vi.fn() },
    hangoutCar: { create: vi.fn().mockResolvedValue({ id: "car1" }), deleteMany: vi.fn() },
    hangoutRider: { createMany: vi.fn() },
    hangoutCost: { create: vi.fn(), deleteMany: vi.fn() },
  };
  const prisma = {
    user: { findMany: vi.fn().mockResolvedValue(members) },
    hangout: {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockResolvedValue({ bucketItemId: "item1" }),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const logHangoutEvent = vi.fn().mockResolvedValue(undefined);
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/hangout-events", () => ({ logHangoutEvent }));
  return { prisma, tx, logHangoutEvent, ...(await import("@/lib/past-hangouts")) };
}

const parse = (mod: Awaited<ReturnType<typeof load>>, over: Record<string, unknown> = {}) =>
  mod.pastHangoutSchema.parse({ ...base, ...over });

describe("pastHangoutSchema", () => {
  beforeEach(() => vi.useFakeTimers());

  it("takes a past hangout and fills the defaults", async () => {
    const mod = await load();

    const parsed = parse(mod, { guests: undefined, cars: undefined, costs: undefined });

    expect(parsed.guests).toEqual([]);
    expect(parsed.stops[0].type).toBe("COMMUTE");
  });

  it.each([
    ["today", "2026-12-21T10:00"],
    ["the future", "2027-01-05T10:00"],
    ["a day that does not exist", "2026-02-30T10:00"],
    ["an hour that does not exist", "2026-12-12T25:00"],
    ["a minute that does not exist", "2026-12-12T10:75"],
    ["before 2000", "1999-12-12T10:00"],
    ["the wrong format", "2026-12-12 19:00"],
  ])("refuses %s as the start", async (_name, startSlot) => {
    const mod = await load();

    expect(mod.pastHangoutSchema.safeParse({ ...base, startSlot }).success).toBe(false);
  });

  it("refuses unknown fields, no stops and a zero-length stop", async () => {
    const mod = await load();

    expect(mod.pastHangoutSchema.safeParse({ ...base, discordThreadId: "1" }).success).toBe(false);
    expect(mod.pastHangoutSchema.safeParse({ ...base, stops: [] }).success).toBe(false);
    expect(
      mod.pastHangoutSchema.safeParse({
        ...base,
        stops: [{ title: "x", durationMinutes: 0 }],
      }).success
    ).toBe(false);
  });
});

describe("planPeople", () => {
  beforeEach(() => vi.useFakeTimers());

  it("resolves members by name, email or discord id, and keeps guests apart", async () => {
    const mod = await load();

    const plan = mod.planPeople(
      parse(mod, {
        attendees: [{ person: "111111111111111111" }, { person: "S@X.test" }],
        guests: [{ name: "Guest One", plusOneOf: "Sam Member", rodeWith: "Alex Admin" }],
        cars: [{ driver: "Alex Admin", riders: [] }],
        costs: [{ title: "Lanes", amountCents: 100, paidBy: "Alex Admin" }],
      }),
      members
    );

    expect(plan).toMatchObject({
      attendees: [{ userId: "u-admin" }, { userId: "u-member" }],
      guests: [{ name: "Guest One", plusOneOfId: "u-member", rodeWithId: "u-admin" }],
      costs: [{ collectorId: "u-admin", participantIds: ["u-admin", "u-member"] }],
    });
  });

  it("never guesses: unknown and ambiguous names come back with candidates", async () => {
    const mod = await load();

    const plan = mod.planPeople(
      parse(mod, {
        attendees: [{ person: "Sam" }, { person: "Jo Park" }],
        guests: [],
        cars: [],
        costs: [],
      }),
      members
    );

    expect(plan).toEqual([
      { path: "attendees[0].person", message: 'No member "Sam"', candidates: ["Sam Member"] },
      {
        path: "attendees[1].person",
        message: 'More than one member matches "Jo Park"',
        candidates: ["Jo Park", "jo  park"],
      },
    ]);
  });

  it("flags people who disagree with each other", async () => {
    const mod = await load();

    const plan = mod.planPeople(
      parse(mod, {
        attendees: [{ person: "Alex Admin" }, { person: "Alex Admin" }],
        guests: [],
        cars: [],
        costs: [],
      }),
      members
    );
    expect(plan).toEqual([{ path: "attendees", message: "The same member is listed twice" }]);

    const odd = mod.planPeople(
      parse(mod, {
        attendees: [{ person: "Alex Admin" }],
        guests: [{ name: "Guest One", plusOneOf: "Sam Member", rodeWith: "Sam Member" }],
        cars: [
          { driver: "Alex Admin", riders: ["Sam Member"] },
          { driver: "Alex Admin", riders: ["Alex Admin"] },
        ],
        costs: [{ title: "x", amountCents: 5, paidBy: "Sam Member", splitBetween: ["Jo Park"] }],
      }),
      members
    ) as { path: string; message: string }[];
    const said = odd.map((problem) => `${problem.path}: ${problem.message}`);
    expect(said).toEqual(
      expect.arrayContaining([
        "guests[0].plusOneOf: This member is not in attendees",
        "cars[0].riders[0]: This member is not in attendees",
        "cars: A member drives two cars",
        "cars: A member is in more than one car",
        "costs[0].paidBy: This member is not in attendees",
        'costs[0].splitBetween[0]: More than one member matches "Jo Park"',
      ])
    );
  });

  it("says when a guest rode with someone who drives no car", async () => {
    const mod = await load();

    const plan = mod.planPeople(
      parse(mod, {
        guests: [{ name: "Guest One", rodeWith: "Sam Member" }],
        cars: [],
        costs: [],
      }),
      members
    );

    expect(plan).toEqual([
      { path: "guests[0].rodeWith", message: "That member drives no car in cars" },
    ]);
  });
});

describe("createPastHangout", () => {
  beforeEach(() => vi.useFakeTimers());

  it("writes the item, hangout, people, car, guests and settled shares in one transaction", async () => {
    const mod = await load();

    const result = await mod.createPastHangout(caller, parse(mod, { key: "bowl-1" }));

    expect(result).toEqual({ ok: true, id: "h1", created: true });
    expect(mod.tx.bucketItem.create.mock.calls[0][0].data).toMatchObject({
      title: "Bowling night",
      status: "DONE",
      suggestedById: "u-admin",
      season: "WINTER",
      seasonYear: 2026,
    });
    expect(mod.tx.hangout.create.mock.calls[0][0].data).toMatchObject({
      status: "SCHEDULED",
      startSlot: "2026-12-12T19:00",
      bucketItemId: "item1",
      apiTokenId: "t1",
      backfillKey: "bowl-1",
    });
    expect(mod.tx.hangout.create.mock.calls[0][0].data.backfilledAt).toBeInstanceOf(Date);
    expect(mod.tx.hangoutStop.createMany.mock.calls[0][0].data).toHaveLength(2);
    expect(mod.tx.hangoutAttendee.createMany.mock.calls[0][0].data[1]).toMatchObject({
      userId: "u-member",
      status: "GOING",
      commute: "Rode with Alex",
    });
    expect(mod.tx.hangoutRider.createMany.mock.calls[0][0].data).toEqual([
      { hangoutId: "h1", carId: "car1", userId: "u-member" },
    ]);
    expect(mod.tx.hangoutGuest.createMany.mock.calls[0][0].data).toEqual([
      {
        hangoutId: "h1",
        name: "Guest One",
        commute: "Rode with Alex",
        plusOneOfId: "u-member",
        carId: "car1",
      },
    ]);
    const cost = mod.tx.hangoutCost.create.mock.calls[0][0].data;
    expect(cost.shares.create).toEqual([
      { userId: "u-admin", amountCents: 3000, paidCents: 3000, status: "CONFIRMED" },
      { userId: "u-member", amountCents: 3001, paidCents: 3001, status: "CONFIRMED" },
    ]);
    expect(mod.logHangoutEvent).toHaveBeenCalledWith(
      expect.objectContaining({ hangoutId: "h1", actorId: "u-admin", kind: "import.api" })
    );
  });

  it("returns the first hangout when the key was already used, writing nothing", async () => {
    const mod = await load();
    mod.prisma.hangout.findUnique.mockResolvedValue({ id: "h9" });

    const result = await mod.createPastHangout(caller, parse(mod, { key: "bowl-1" }));

    expect(result).toEqual({ ok: true, id: "h9", created: false });
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("stops at 30 creates an hour", async () => {
    const mod = await load();
    mod.prisma.hangout.count.mockResolvedValue(30);

    const result = await mod.createPastHangout(caller, parse(mod));

    expect(result).toMatchObject({ ok: false, status: 429 });
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("answers 422 with the problems and writes nothing when a person does not match", async () => {
    const mod = await load();

    const result = await mod.createPastHangout(
      caller,
      parse(mod, { attendees: [{ person: "Nobody" }], guests: [], cars: [], costs: [] })
    );

    expect(result).toMatchObject({
      ok: false,
      status: 422,
      problems: [{ path: "attendees[0].person" }],
    });
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("replace, delete and list", () => {
  beforeEach(() => vi.useFakeTimers());

  it("replaces every child row of its own hangout", async () => {
    const mod = await load();

    const result = await mod.replacePastHangout(caller, "h1", parse(mod));

    expect(result).toEqual({ ok: true, id: "h1", created: false });
    expect(mod.prisma.hangout.findFirst.mock.calls[0][0].where).toEqual({
      id: "h1",
      apiTokenId: "t1",
      backfilledAt: { not: null },
    });
    for (const table of [
      mod.tx.hangoutStop,
      mod.tx.hangoutAttendee,
      mod.tx.hangoutGuest,
      mod.tx.hangoutCar,
      mod.tx.hangoutCost,
    ]) {
      expect(table.deleteMany).toHaveBeenCalledWith({ where: { hangoutId: "h1" } });
    }
    expect(mod.tx.bucketItem.update).toHaveBeenCalled();
    expect(mod.tx.hangoutStop.createMany).toHaveBeenCalled();
  });

  it("404s a hangout the token did not make, and 422s bad people before deleting anything", async () => {
    const mod = await load();
    mod.prisma.hangout.findFirst.mockResolvedValueOnce(null);

    expect(await mod.replacePastHangout(caller, "h2", parse(mod))).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();

    const bad = await mod.replacePastHangout(
      caller,
      "h1",
      parse(mod, { attendees: [{ person: "Nobody" }], guests: [], cars: [], costs: [] })
    );
    expect(bad).toMatchObject({ ok: false, status: 422 });
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("deletes its hangout and the item, unless the item has photos or other hangouts", async () => {
    const mod = await load();
    const found = (driveFolderId: string | null, hangouts: number) => ({
      bucketItemId: "item1",
      bucketItem: { driveFolderId, _count: { hangouts } },
    });

    mod.prisma.hangout.findFirst.mockResolvedValueOnce(found(null, 1));
    expect(await mod.deletePastHangout(caller, "h1")).toBe(true);
    expect(mod.tx.bucketItem.delete).toHaveBeenCalledWith({ where: { id: "item1" } });

    mod.tx.bucketItem.delete.mockClear();
    mod.prisma.hangout.findFirst.mockResolvedValueOnce(found("folder", 1));
    await mod.deletePastHangout(caller, "h1");
    mod.prisma.hangout.findFirst.mockResolvedValueOnce(found(null, 2));
    await mod.deletePastHangout(caller, "h1");
    expect(mod.tx.bucketItem.delete).not.toHaveBeenCalled();

    mod.prisma.hangout.findFirst.mockResolvedValueOnce(null);
    expect(await mod.deletePastHangout(caller, "h3")).toBe(false);
  });

  it("lists only this token's backfilled hangouts, with counts", async () => {
    const mod = await load();
    mod.prisma.hangout.findMany.mockResolvedValue([
      {
        id: "h1",
        title: "Bowling",
        startSlot: "2026-12-12T19:00",
        backfillKey: "k",
        _count: { attendees: 2, guests: 1, stops: 2, cars: 1 },
      },
    ]);

    expect(await mod.listPastHangouts(caller)).toEqual([
      {
        id: "h1",
        title: "Bowling",
        startSlot: "2026-12-12T19:00",
        backfillKey: "k",
        attendees: 2,
        guests: 1,
        stops: 2,
        cars: 1,
      },
    ]);
    expect(mod.prisma.hangout.findMany.mock.calls[0][0].where).toEqual({
      apiTokenId: "t1",
      backfilledAt: { not: null },
    });
  });
});
