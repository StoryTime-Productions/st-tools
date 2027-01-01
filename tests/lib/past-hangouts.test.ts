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
    hangoutTransit: { createMany: vi.fn(), deleteMany: vi.fn() },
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
  const loadStops = vi.fn().mockResolvedValue([]);
  const buildCommute = vi.fn();
  const locateAddress = vi.fn(async (address: string | null) =>
    address === "1 Main St" ? { address, lat: 45.5, lon: -73.6 } : null
  );
  vi.doMock("@/lib/transit-resolve", () => ({ loadStops, buildCommute }));
  vi.doMock("@/lib/tomtom", () => ({ locateAddress }));
  return {
    prisma,
    tx,
    logHangoutEvent,
    loadStops,
    buildCommute,
    locateAddress,
    ...(await import("@/lib/past-hangouts")),
  };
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

  it("refuses anyone whose travel is not recorded", async () => {
    const mod = await load();
    const input = mod.pastHangoutSchema.parse({
      ...base,
      attendees: [{ person: "Alex Admin" }, { person: "Jo Park" }],
      cars: [],
      guests: [{ name: "Guest One" }, { name: "Guest Two", commute: "Took the bus" }],
      costs: [],
    });
    const problems = mod.planPeople(input, members.slice(0, 3));
    expect(problems).toEqual([
      expect.objectContaining({ path: "attendees[0]" }),
      expect.objectContaining({ path: "attendees[1]" }),
      expect.objectContaining({ path: "guests[0]" }),
    ]);
  });

  it("resolves members by name, email or discord id, and keeps guests apart", async () => {
    const mod = await load();

    const plan = mod.planPeople(
      parse(mod, {
        attendees: [{ person: "111111111111111111" }, { person: "S@X.test", commute: "Walked" }],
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

    expect(result).toEqual({ ok: true, id: "h1", created: true, commutes: [] });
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
        plusOneOfId: "u-member",
        carId: "car1",
        commute: null,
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

    expect(result).toEqual({ ok: true, id: "h1", created: false, commutes: [] });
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
      mod.tx.hangoutTransit,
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

describe("commutes", () => {
  beforeEach(() => vi.useFakeTimers());

  const metro = { mode: "metro", line: "Orange", from: "Berri", to: "Plamondon" };
  const built = (minutes = 40) => ({
    plan: {
      start: "x",
      end: "y",
      minutes,
      legs: [
        {
          mode: "SUBWAY",
          line: "2",
          from: { name: "Station Berri-UQAM", lat: 45.5, lon: -73.56 },
          to: { name: "Station Plamondon", lat: 45.49, lon: -73.64 },
          path: [],
        },
      ],
    },
    approximate: false,
    steps: ["STM 2: Station Berri-UQAM to Station Plamondon (14 min)"],
    warnings: [],
  });

  describe("input", () => {
    it("needs a line and both stations for a ride, but not a line for the REM", async () => {
      const mod = await load();
      const refuse = (legs: unknown[]) =>
        mod.pastHangoutSchema.safeParse({
          ...base,
          commutes: [{ person: "Alex Admin", direction: "there", legs }],
        });

      expect(refuse([{ mode: "metro", from: "Berri", to: "Plamondon" }]).success).toBe(false);
      expect(refuse([{ mode: "bus", line: "80", from: "A" }]).success).toBe(false);
      expect(refuse([{ mode: "rem", from: "A", to: "B" }]).success).toBe(true);
      expect(refuse([metro]).success).toBe(true);
    });

    it("accepts an Uber leg with no line, and even with no places (they default)", async () => {
      const mod = await load();
      const accept = (legs: unknown[]) =>
        mod.pastHangoutSchema.safeParse({
          ...base,
          commutes: [{ person: "Alex Admin", direction: "back", legs }],
        }).success;

      expect(accept([{ mode: "uber", from: "1 Main St", to: "9 Elm St" }])).toBe(true);
      expect(accept([metro, { mode: "uber" }])).toBe(true);
    });

    it("a walk-only commute needs from and to; a walk leg beside a ride does not", async () => {
      const mod = await load();
      const commute = (extra: object, legs: unknown[]) =>
        mod.pastHangoutSchema.safeParse({
          ...base,
          commutes: [{ person: "Alex Admin", direction: "there", legs, ...extra }],
        }).success;

      expect(commute({}, [{ mode: "walk" }])).toBe(false);
      expect(commute({ from: "A", to: "B" }, [{ mode: "walk" }])).toBe(true);
      expect(commute({}, [{ mode: "walk" }, metro])).toBe(true);
    });

    it("only an attendee can have a commute, once per direction", async () => {
      const mod = await load();
      const commutes = [
        { person: "Pat Quinn", direction: "there", legs: [metro] },
        { person: "Alex Admin", direction: "there", legs: [metro] },
        { person: "Alex Admin", direction: "there", legs: [metro] },
      ];

      const everyone = [
        ...members,
        { id: "u-pat", name: "Pat Quinn", email: "p@x.test", discordId: null },
      ];
      const plan = mod.planPeople(parse(mod, { commutes }), everyone) as {
        path: string;
        message: string;
      }[];

      expect(plan.map((problem) => `${problem.path}: ${problem.message}`)).toEqual([
        "commutes[0].person: This member is not in attendees",
        "commutes[2].person: Two there commutes for the same member",
      ]);
    });
  });

  describe("storing", () => {
    it("never asks the planner when there are no commutes", async () => {
      const mod = await load();

      await mod.createPastHangout(caller, parse(mod));

      expect(mod.loadStops).not.toHaveBeenCalled();
      expect(mod.tx.hangoutTransit.createMany).not.toHaveBeenCalled();
    });

    it("ends 'there' as the first real stop begins and starts 'back' as the last one ends", async () => {
      const mod = await load();
      mod.buildCommute.mockResolvedValue(built(40));

      const result = await mod.createPastHangout(
        caller,
        parse(mod, {
          commutes: [
            { person: "Sam Member", direction: "there", legs: [metro] },
            { person: "Sam Member", direction: "back", legs: [metro] },
          ],
        })
      );

      const rows = mod.tx.hangoutTransit.createMany.mock.calls[0][0].data;
      // the drive stop takes 19:00-19:30, so the bowling starts 19:30 Toronto (00:30Z)
      expect(rows[0]).toMatchObject({
        hangoutId: "h1",
        userId: "u-member",
        direction: "PICKUP",
        startLat: 45.5,
        startLon: -73.56,
        destAddress: null,
      });
      expect(rows[0].route).toMatchObject({
        start: "2026-12-12T23:50:00.000Z",
        end: "2026-12-13T00:30:00.000Z",
        minutes: 40,
        computedAt: expect.any(String),
      });
      // the last stop ends 19:00 + 30 + 120 = 21:30 Toronto (02:30Z)
      expect(rows[1]).toMatchObject({ direction: "DROPOFF", destAddress: "Station Plamondon" });
      expect(rows[1].route).toMatchObject({
        start: "2026-12-13T02:30:00.000Z",
        end: "2026-12-13T03:10:00.000Z",
      });
      expect(result).toMatchObject({
        ok: true,
        commutes: [
          { person: "Sam Member", direction: "there", minutes: 40, approximate: false },
          { person: "Sam Member", direction: "back", minutes: 40 },
        ],
      });
    });

    it("uses a stated leave time, and their saved home as the start and end", async () => {
      const mod = await load();
      mod.prisma.user.findMany.mockResolvedValue(
        members.map((member) =>
          member.id === "u-member"
            ? { ...member, homeAddress: "12 Rue Test", homeLat: 45.5, homeLon: -73.56 }
            : member
        )
      );
      mod.buildCommute.mockResolvedValue(built(30));

      await mod.createPastHangout(
        caller,
        parse(mod, {
          commutes: [
            { person: "Sam Member", direction: "there", leftAt: "2026-12-12T18:10", legs: [metro] },
            { person: "Sam Member", direction: "back", legs: [metro] },
          ],
        })
      );

      const [there, back] = mod.buildCommute.mock.calls.map((call) => call[1]);
      expect(there.origin).toEqual({ name: "12 Rue Test", lat: 45.5, lon: -73.56 });
      expect(back.destination).toEqual({ name: "12 Rue Test", lat: 45.5, lon: -73.56 });
      expect(mod.buildCommute.mock.calls[0][0].leftAt).toEqual(new Date("2026-12-12T23:10:00Z"));
      expect(mod.tx.hangoutTransit.createMany.mock.calls[0][0].data[0].route.start).toBe(
        "2026-12-12T23:10:00.000Z"
      );
    });

    it("puts typed addresses on the map when it can, and falls back to the station when it cannot", async () => {
      const mod = await load();
      mod.buildCommute.mockResolvedValue(built(30));
      mod.locateAddress.mockResolvedValueOnce({ address: "5 Elm St", lat: 45.4, lon: -73.5 });

      await mod.createPastHangout(
        caller,
        parse(mod, {
          commutes: [
            { person: "Sam Member", direction: "there", from: "5 elm", legs: [metro] },
            { person: "Alex Admin", direction: "there", from: "nowhere", legs: [metro] },
          ],
        })
      );

      const rows = mod.tx.hangoutTransit.createMany.mock.calls[0][0].data;
      expect(rows[0]).toMatchObject({ startAddress: "5 elm", startLat: 45.4, startLon: -73.5 });
      expect(rows[1]).toMatchObject({ startAddress: "nowhere", startLat: 45.5, startLon: -73.56 });
    });

    it("says when the transit planner is down and writes nothing", async () => {
      const mod = await load();
      mod.loadStops.mockResolvedValue({ error: "unreachable" });

      const result = await mod.createPastHangout(
        caller,
        parse(mod, { commutes: [{ person: "Sam Member", direction: "there", legs: [metro] }] })
      );

      expect(result).toMatchObject({ ok: false, status: 503 });
      expect(mod.prisma.$transaction).not.toHaveBeenCalled();
    });

    it("returns every station that did not match, as a 422, and writes nothing", async () => {
      const mod = await load();
      mod.buildCommute.mockResolvedValue({
        problems: [
          {
            path: "commutes[0].legs[0].to",
            message: 'No metro station "X"',
            candidates: ["Station Y"],
          },
        ],
      });

      const result = await mod.createPastHangout(
        caller,
        parse(mod, { commutes: [{ person: "Sam Member", direction: "there", legs: [metro] }] })
      );

      expect(result).toMatchObject({
        ok: false,
        status: 422,
        problems: [{ path: "commutes[0].legs[0].to", candidates: ["Station Y"] }],
      });
      expect(mod.prisma.$transaction).not.toHaveBeenCalled();
    });

    it("a replace re-resolves them and swaps the stored rows", async () => {
      const mod = await load();
      mod.buildCommute.mockResolvedValue(built(25));

      const result = await mod.replacePastHangout(
        caller,
        "h1",
        parse(mod, { commutes: [{ person: "Sam Member", direction: "there", legs: [metro] }] })
      );

      expect(mod.tx.hangoutTransit.deleteMany).toHaveBeenCalledWith({ where: { hangoutId: "h1" } });
      expect(mod.tx.hangoutTransit.createMany).toHaveBeenCalledOnce();
      expect(result).toMatchObject({ ok: true, commutes: [{ minutes: 25 }] });
    });
  });
});

describe("an address the map can't place", () => {
  beforeEach(() => vi.useFakeTimers());

  it("is refused on create and on replace, and nothing is written", async () => {
    const mod = await load();
    mod.locateAddress.mockResolvedValue(null);
    const problem = expect.objectContaining({
      ok: false,
      status: 422,
      problems: [{ path: "stops[1].address", message: `Couldn't find "1 Main St" on the map` }],
    });

    await expect(mod.createPastHangout(caller, parse(mod))).resolves.toEqual(problem);
    await expect(mod.replacePastHangout(caller, "h1", parse(mod))).resolves.toEqual(problem);
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();
  });
});
