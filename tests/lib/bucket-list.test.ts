import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUCKET_STATUSES,
  canManageItem,
  disambiguate,
  doneDay,
  groupBySeason,
  groupByStatus,
  normalizeNotes,
  normalizeTitle,
  parseBucketInput,
  seasonLabel,
  seasonOfDay,
  slotDateLabel,
  noteProse,
  noteWhere,
  statusLabel,
  unpaidLabel,
  type BucketItemView,
} from "@/lib/bucket-list-core";

const view = (id: string, over: Partial<BucketItemView> = {}): BucketItemView => ({
  id,
  title: id,
  notes: null,
  status: "TODO",
  season: null,
  seasonYear: null,
  suggestedById: "u1",
  suggestedByName: "Alice",
  hangoutId: null,
  hangoutTitle: null,
  hangoutEnded: false,
  driveFolderId: null,
  coverFileId: null,
  photoCount: null,
  firstPhotoId: null,
  place: null,
  description: null,
  people: [],
  doneAt: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  tags: [],
  discordMessageUrl: null,
  stops: [],
  hangoutCoverUrl: null,
  hangoutSlot: null,
  eventStart: null,
  eventMinutes: null,
  ...over,
});

describe("bucket list wording", () => {
  it("labels statuses in column order", () => {
    expect(BUCKET_STATUSES.map(statusLabel)).toEqual(["To do", "In plan", "Done"]);
  });

  it("writes the season with or without a year", () => {
    expect(seasonLabel("SUMMER", 2027)).toBe("Summer 2027");
    expect(seasonLabel("FALL", null)).toBe("Fall");
    expect(seasonLabel(null, null)).toBeNull();
  });

  it("puts a day in its meteorological season, the year being the calendar year", () => {
    expect(seasonOfDay("2026-03-01")).toEqual({ season: "SPRING", seasonYear: 2026 });
    expect(seasonOfDay("2026-05-31")).toEqual({ season: "SPRING", seasonYear: 2026 });
    expect(seasonOfDay("2026-06-01")).toEqual({ season: "SUMMER", seasonYear: 2026 });
    expect(seasonOfDay("2026-08-31")).toEqual({ season: "SUMMER", seasonYear: 2026 });
    expect(seasonOfDay("2026-09-01")).toEqual({ season: "FALL", seasonYear: 2026 });
    expect(seasonOfDay("2026-11-30")).toEqual({ season: "FALL", seasonYear: 2026 });
    // December counts toward the winter of its own year; January and February are the next one
    expect(seasonOfDay("2026-12-18")).toEqual({ season: "WINTER", seasonYear: 2026 });
    expect(seasonOfDay("2027-01-15")).toEqual({ season: "WINTER", seasonYear: 2027 });
    expect(seasonOfDay("2027-02-28")).toEqual({ season: "WINTER", seasonYear: 2027 });
  });

  it("takes the day a Done item happened from its hangout, else from when it was marked done", () => {
    expect(doneDay("2026-10-12T09:00", new Date("2026-12-01T00:00:00Z"))).toBe("2026-10-12");
    // 03:30 UTC on Dec 1 is still Nov 30 in Toronto
    expect(doneDay(null, new Date("2026-12-01T03:30:00Z"))).toBe("2026-11-30");
    expect(doneDay(null, null)).toBeNull();
  });

  it("writes a hangout start as a short date, or says there is none yet", () => {
    expect(slotDateLabel("2026-12-06T18:00")).toBe("Sun, Dec 6");
    expect(slotDateLabel(null)).toBe("No date yet");
  });

  it("numbers only the options whose title and detail both collide", () => {
    const option = (id: string, title: string, detail: string) => ({ id, title, detail });
    expect(
      disambiguate([
        option("a", "Board games", "No date yet"),
        option("b", "Board games", "Sun, Dec 6"),
        option("c", "Board games", "No date yet"),
        option("d", "Picnic", "No date yet"),
      ])
    ).toEqual([
      option("a", "Board games", "No date yet (1 of 2)"),
      option("b", "Board games", "Sun, Dec 6"),
      option("c", "Board games", "No date yet (2 of 2)"),
      option("d", "Picnic", "No date yet"),
    ]);
    expect(disambiguate([])).toEqual([]);
  });

  it("tidies and caps titles and notes", () => {
    expect(normalizeTitle("  Go   camping ")).toBe("Go camping");
    expect(normalizeTitle("x".repeat(100))).toHaveLength(80);
    expect(normalizeNotes("  bring snacks ")).toBe("bring snacks");
    expect(normalizeNotes("   ")).toBeNull();
    expect(normalizeNotes(null)).toBeNull();
    expect(normalizeNotes(undefined)).toBeNull();
    expect(normalizeNotes("y".repeat(2000))).toHaveLength(1000);
  });
});

describe("parseBucketInput", () => {
  it("accepts a title alone", () => {
    expect(parseBucketInput({ title: " Skydiving " })).toEqual({
      ok: true,
      value: { title: "Skydiving", notes: null, season: null, seasonYear: null },
    });
  });

  it("accepts a season with and without a year", () => {
    expect(
      parseBucketInput({ title: "Beach", notes: "sunscreen", season: "SUMMER", seasonYear: 2027 })
    ).toEqual({
      ok: true,
      value: { title: "Beach", notes: "sunscreen", season: "SUMMER", seasonYear: 2027 },
    });
    expect(parseBucketInput({ title: "Beach", season: "SUMMER" })).toMatchObject({ ok: true });
  });

  it("refuses an empty title", () => {
    expect(parseBucketInput({ title: "   " })).toEqual({ ok: false, error: "Give it a title." });
  });

  it("refuses an unknown season", () => {
    expect(parseBucketInput({ title: "x", season: "MONSOON" })).toEqual({
      ok: false,
      error: "Pick a valid season.",
    });
  });

  it("refuses a year without a season", () => {
    expect(parseBucketInput({ title: "x", seasonYear: 2027 })).toEqual({
      ok: false,
      error: "Pick a season to go with the year.",
    });
  });

  it("refuses a year out of range or not whole", () => {
    for (const seasonYear of [1999, 2101, 2027.5]) {
      expect(parseBucketInput({ title: "x", season: "FALL", seasonYear })).toEqual({
        ok: false,
        error: "Pick a valid year.",
      });
    }
  });
});

describe("canManageItem", () => {
  it("lets the suggester and any admin manage, nobody else", () => {
    const item = { suggestedById: "u1" };
    expect(canManageItem(item, { id: "u1", role: "MEMBER" })).toBe(true);
    expect(canManageItem(item, { id: "u2", role: "ADMIN" })).toBe(true);
    expect(canManageItem(item, { id: "u2", role: "MEMBER" })).toBe(false);
  });

  it("leaves a Done item to the admins, even for its suggester", () => {
    const item = { suggestedById: "u1", status: "DONE" as const };
    expect(canManageItem(item, { id: "u1", role: "MEMBER" })).toBe(false);
    expect(canManageItem(item, { id: "u2", role: "ADMIN" })).toBe(true);
  });

  it("leaves an item with a deleted suggester to admins", () => {
    const item = { suggestedById: null };
    expect(canManageItem(item, { id: "u1", role: "MEMBER" })).toBe(false);
    expect(canManageItem(item, { id: "u1", role: "ADMIN" })).toBe(true);
  });
});

describe("groupByStatus", () => {
  it("splits by status, newest first", () => {
    const d = (day: number) => new Date(`2026-11-${String(day).padStart(2, "0")}T00:00:00Z`);
    const grouped = groupByStatus([
      view("t2", { createdAt: d(5) }),
      view("t1", { createdAt: d(2) }),
      view("p1", { status: "IN_PLAN", createdAt: d(9) }),
      view("p0", { status: "IN_PLAN", createdAt: d(3) }),
      view("d1", { status: "DONE", doneAt: d(10) }),
      view("d2", { status: "DONE", doneAt: d(20) }),
      view("d3", { status: "DONE", doneAt: null, createdAt: d(15) }),
    ]);
    expect(grouped.TODO.map((i) => i.id)).toEqual(["t2", "t1"]);
    expect(grouped.IN_PLAN.map((i) => i.id)).toEqual(["p1", "p0"]);
    expect(grouped.DONE.map((i) => i.id)).toEqual(["d2", "d3", "d1"]);
  });

  it("returns empty columns for an empty list", () => {
    expect(groupByStatus([])).toEqual({ TODO: [], IN_PLAN: [], DONE: [] });
  });

  it("falls back to the created date for a Done item missing doneAt on either side", () => {
    const grouped = groupByStatus([
      view("a", { status: "DONE", doneAt: null, createdAt: new Date("2026-11-02T00:00:00Z") }),
      view("b", { status: "DONE", doneAt: null, createdAt: new Date("2026-11-09T00:00:00Z") }),
    ]);
    expect(grouped.DONE.map((i) => i.id)).toEqual(["b", "a"]);
  });
});

describe("groupBySeason", () => {
  it("orders newest year first, winter down to spring, then no year, then no season", () => {
    const groups = groupBySeason([
      view("none"),
      view("fall26", { season: "FALL", seasonYear: 2026 }),
      view("anyFall", { season: "FALL" }),
      view("spring27", { season: "SPRING", seasonYear: 2027 }),
      view("winter26", { season: "WINTER", seasonYear: 2026 }),
      view("fall26b", { season: "FALL", seasonYear: 2026 }),
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      "Spring 2027",
      "Winter 2026",
      "Fall 2026",
      "Fall",
      "No season",
    ]);
    // items keep the order they came in, which groupByStatus already made newest first
    expect(groups[2].items.map((i) => i.id)).toEqual(["fall26", "fall26b"]);
  });

  it("can keep the order items came in, for a column sorted by event date", () => {
    const items = [
      view("june", { season: "SUMMER", seasonYear: 2027 }),
      view("january", { season: "WINTER", seasonYear: 2027 }),
    ];
    expect(groupBySeason(items, { keepOrder: true }).map((g) => g.label)).toEqual([
      "Summer 2027",
      "Winter 2027",
    ]);
  });

  it("returns no groups for no items", () => {
    expect(groupBySeason([])).toEqual([]);
  });
});

describe("bucket list queries", () => {
  beforeEach(() => vi.resetModules());

  const row = (over: Record<string, unknown> = {}) => ({
    id: "b1",
    title: "Camping",
    notes: "n",
    status: "IN_PLAN",
    season: "SUMMER",
    seasonYear: 2027,
    suggestedById: "u1",
    driveFolderId: "f1",
    coverFileId: null,
    discordMessageUrl: "https://discord.com/channels/1/2/3",
    doneAt: null,
    createdAt: new Date("2026-11-01T00:00:00Z"),
    suggestedBy: { name: "Alice" },
    hangouts: [
      {
        id: "h1",
        title: "Lake day",
        description: "A day on the water.",
        status: "SCHEDULED",
        startSlot: "2026-10-03T19:30",
        stops: [
          { durationMinutes: 30, arriveBy: null, type: "COMMUTE", title: "Drive" },
          { durationMinutes: 120, arriveBy: null, type: "LOCATION", title: "Lac Saint-Louis" },
        ],
        attendees: [
          { user: { id: "u-bob", name: "Bob", email: "b@x.test", avatarUrl: "https://img/b.png" } },
          { user: { id: "u-cy", name: null, email: "cy@x.test", avatarUrl: null } },
        ],
        guests: [{ name: "Rowan" }],
      },
    ],
    tags: [{ name: "outdoors" }, { name: "summer" }],
    ...over,
  });

  async function load(prismaOver: Record<string, unknown>, photos?: unknown) {
    const prisma = { bucketItem: prismaOver };
    vi.doMock("@/lib/prisma", () => ({ prisma }));
    vi.doMock("@/lib/drive", () => ({ listFolderPhotos: vi.fn().mockResolvedValue(photos) }));
    return import("@/lib/bucket-list");
  }

  it("groups the whole list by status with names and tags resolved", async () => {
    const findMany = vi
      .fn()
      .mockResolvedValue([
        row(),
        row({ id: "b2", status: "TODO", suggestedBy: null, hangouts: [] }),
      ]);
    const { getBucketList } = await load({ findMany });
    const list = await getBucketList();
    expect(findMany).toHaveBeenCalledOnce();
    expect(list.IN_PLAN[0]).toMatchObject({
      place: "Lac Saint-Louis",
      description: "A day on the water.",
      people: [
        { id: "u-bob", name: "Bob", avatarUrl: "https://img/b.png", member: true },
        { id: "u-cy", name: "cy", avatarUrl: null, member: true },
        { id: null, name: "Rowan", avatarUrl: null, member: false },
      ],
      id: "b1",
      suggestedByName: "Alice",
      hangoutId: "h1",
      hangoutTitle: "Lake day",
      hangoutEnded: true,
      tags: ["outdoors", "summer"],
      discordMessageUrl: "https://discord.com/channels/1/2/3",
      // the commute is left out; the clock is pinned by the 19:30 start plus the 30 minute drive
      stops: [{ title: "Lac Saint-Louis", when: "8:00 PM", durationMinutes: 120 }],
    });
    expect(list.TODO[0]).toMatchObject({
      id: "b2",
      suggestedByName: null,
      hangoutId: null,
      hangoutTitle: null,
      hangoutEnded: false,
    });
  });

  it("works out what the viewer still has to answer or pay", async () => {
    const share = (userId: string, status: string, paidCents = 0) => ({
      userId,
      status,
      amountCents: 2000,
      paidCents,
    });
    const base = row().hangouts[0];
    const collecting = row({
      hangouts: [
        {
          ...base,
          status: "COLLECTING",
          startSlot: null,
          availabilityDeadline: new Date("2999-01-01T00:00:00Z"),
          availability: [{ userId: "someone-else" }],
        },
      ],
    });
    const owing = row({
      id: "b2",
      status: "DONE",
      hangouts: [
        {
          ...base,
          costs: [{ shares: [share("me", "UNPAID", 150), share("other", "SENT")] }],
        },
      ],
    });
    const { getBucketList } = await load({
      findMany: vi.fn().mockResolvedValue([collecting, owing]),
    });
    const list = await getBucketList("me");

    expect(list.IN_PLAN[0].hangoutState).toMatchObject({
      phase: "COLLECTING",
      needsAvailability: true,
      deadlinePassed: false,
      owedCents: 0,
    });
    expect(list.DONE[0].hangoutState).toMatchObject({
      phase: "SETTLING_UP",
      unpaid: 2,
      toConfirm: 1,
      needsAvailability: false,
      owedCents: 1850,
    });
  });

  it("shows a Done item's season and year from the day it happened, not what was saved", async () => {
    const done = row({
      id: "d1",
      status: "DONE",
      season: "SUMMER",
      seasonYear: 2030,
      doneAt: new Date("2026-12-19T02:00:00Z"),
      hangouts: [{ ...row().hangouts[0], startSlot: "2026-10-12T09:00" }],
    });
    const planned = row({ id: "p1", status: "IN_PLAN", season: "SUMMER", seasonYear: 2027 });
    const findMany = vi.fn().mockResolvedValue([done, planned]);
    const { getBucketList } = await load({ findMany });
    const list = await getBucketList();
    expect(list.DONE[0]).toMatchObject({ season: "FALL", seasonYear: 2026 });
    // an item still being planned keeps the season it was given
    expect(list.IN_PLAN[0]).toMatchObject({ season: "SUMMER", seasonYear: 2027 });
  });

  it("gives a stop no clock time while nothing pins it, and no stops without a hangout", async () => {
    const unpinned = row({
      hangouts: [
        {
          ...row().hangouts[0],
          startSlot: null,
          stops: [{ durationMinutes: 45, arriveBy: null, type: "LOCATION", title: "Escape room" }],
        },
      ],
    });
    const findMany = vi.fn().mockResolvedValue([unpinned, row({ id: "b3", hangouts: [] })]);
    const { getBucketList } = await load({ findMany });
    const list = await getBucketList();
    expect(list.IN_PLAN.find((item) => item.id === "b1")?.stops).toEqual([
      { title: "Escape room", when: null, durationMinutes: 45 },
    ]);
    expect(list.IN_PLAN.find((item) => item.id === "b3")?.stops).toEqual([]);
  });

  it("looks in each Done item's folder for its cover and photo count", async () => {
    const grouped = { TODO: [view("t1")], IN_PLAN: [], DONE: [] as BucketItemView[] };
    const withFolder = view("d1", { status: "DONE", driveFolderId: "f1" });
    const noFolder = view("d2", { status: "DONE" });
    grouped.DONE.push(withFolder, noFolder);

    const ok = await load(
      {},
      {
        state: "ok",
        photos: [
          { id: "p1", name: "a.jpg" },
          { id: "p2", name: "b.jpg" },
        ],
      }
    );
    const covered = await ok.withPhotoCovers(grouped);
    expect(covered.DONE[0]).toMatchObject({ photoCount: 2, firstPhotoId: "p1" });
    expect(covered.DONE[1]).toMatchObject({ photoCount: null, firstPhotoId: null });
    expect(covered.TODO).toBe(grouped.TODO);

    vi.resetModules();
    const failed = await load({}, { state: "not-shared" });
    expect((await failed.withPhotoCovers(grouped)).DONE[0]).toMatchObject({
      photoCount: null,
      firstPhotoId: null,
    });
  });

  it("finds one item by id, or null", async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(row()).mockResolvedValueOnce(null);
    const { getBucketItem } = await load({ findUnique });
    expect(await getBucketItem("b1")).toMatchObject({ id: "b1", driveFolderId: "f1" });
    expect(await getBucketItem("nope")).toBeNull();
  });

  it("shows an item's current hangout: the newest one that was not cancelled", async () => {
    const findMany = vi.fn().mockResolvedValue([row()]);
    const { getBucketList } = await load({ findMany });
    await getBucketList();
    const include = findMany.mock.calls[0][0].include;
    expect(include.hangouts).toMatchObject({
      where: { status: { not: "CANCELLED" } },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
  });

  it("finds the item a hangout belongs to, or null", async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(row()).mockResolvedValueOnce(null);
    const { getBucketItemForHangout } = await load({ findFirst });
    expect(await getBucketItemForHangout("h1")).toMatchObject({ id: "b1", hangoutId: "h1" });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { hangouts: { some: { id: "h1" } } } })
    );
    expect(await getBucketItemForHangout("h2")).toBeNull();
  });
});

describe("noteProse and noteWhere", () => {
  const notes = "Where: La Voie\nWith: Ellis, Rowan\nCollecting the yearbooks.";

  it("keeps only the prose of a backfilled note", () => {
    expect(noteProse(notes)).toBe("Collecting the yearbooks.");
    expect(noteProse("Where: La Voie\nWith: A")).toBeNull();
    expect(noteProse(null)).toBeNull();
    expect(noteProse("Pick one Saturday.")).toBe("Pick one Saturday.");
  });

  it("reads the place from the Where line", () => {
    expect(noteWhere(notes)).toBe("La Voie");
    expect(noteWhere("no place here")).toBeNull();
    expect(noteWhere(null)).toBeNull();
  });
});

describe("hangout state on the list", () => {
  const state = (over: object) => ({
    phase: "COLLECTING" as const,
    unpaid: 0,
    toConfirm: 0,
    deadline: null as string | null,
    deadlinePassed: false,
    needsAvailability: false,
    owedCents: 0,
    ...over,
  });

  it("orders In plan by date, then the ones still collecting by deadline", () => {
    const plan = (id: string, over: Partial<BucketItemView>) =>
      view(id, { status: "IN_PLAN", ...over });
    const { IN_PLAN } = groupByStatus([
      plan("later-deadline", { hangoutState: state({ deadline: "2027-02-01T00:00:00Z" }) }),
      plan("second", { hangoutSlot: "2027-03-02T10:00" }),
      plan("sooner-deadline", { hangoutState: state({ deadline: "2027-01-01T00:00:00Z" }) }),
      plan("first", { hangoutSlot: "2027-01-05T10:00" }),
    ]);
    expect(IN_PLAN.map((item) => item.id)).toEqual([
      "first",
      "second",
      "sooner-deadline",
      "later-deadline",
    ]);
  });

  it("words the money still out", () => {
    expect(unpaidLabel(state({ phase: "SETTLING_UP", unpaid: 2 }))).toBe("2 unpaid");
    expect(unpaidLabel(state({ phase: "SETTLING_UP", unpaid: 2, toConfirm: 1 }))).toBe(
      "1 unpaid · 1 to confirm"
    );
    expect(unpaidLabel(state({ phase: "DONE" }))).toBeNull();
  });
});
