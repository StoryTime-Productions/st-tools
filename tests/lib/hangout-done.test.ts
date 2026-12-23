import { beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-12-20T12:00:00Z");

const hangout = (over: Record<string, unknown> = {}) => ({
  id: "h1",
  title: "Bowling night",
  startSlot: "2026-12-12T19:00",
  bucketItemId: "b1",
  bucketItem: { driveFolderId: null },
  stops: [
    { durationMinutes: 30, arriveBy: null, type: "COMMUTE", title: "Drive" },
    { durationMinutes: 120, arriveBy: null, type: "LOCATION", title: "Pins & Co" },
  ],
  ...over,
});

async function load(driveOn = true) {
  vi.resetModules();
  const prisma = {
    hangout: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    hangoutEvent: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
    },
    bucketItem: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  const claim = vi.fn().mockResolvedValue(true);
  const unclaim = vi.fn().mockResolvedValue(undefined);
  const postToChannel = vi.fn().mockResolvedValue("m-1");
  const createEventFolder = vi.fn().mockResolvedValue({ id: "f1", link: "x" });
  const renameFolder = vi.fn().mockResolvedValue("renamed");
  const deleteFolder = vi.fn().mockResolvedValue(true);
  const listFolderPhotos = vi.fn().mockResolvedValue({ state: "ok", photos: [] });
  const logHangoutEvent = vi.fn().mockResolvedValue(undefined);
  const logBotPost = vi.fn().mockResolvedValue(undefined);
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/bot-tick", () => ({ claim, unclaim }));
  vi.doMock("@/lib/discord", () => ({ postToChannel }));
  vi.doMock("@/lib/drive", () => ({
    createEventFolder,
    deleteFolder,
    renameFolder,
    listFolderPhotos,
    driveConfigured: () => driveOn,
  }));
  vi.doMock("@/lib/hangout-events", () => ({ logHangoutEvent, logBotPost }));
  const mod = await import("@/lib/hangout-done");
  return {
    ...mod,
    prisma,
    claim,
    unclaim,
    postToChannel,
    createEventFolder,
    deleteFolder,
    renameFolder,
    listFolderPhotos,
    logHangoutEvent,
    logBotPost,
  };
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("DRIVE_ST_UFF_FOLDER_ID", "parent-folder");
});

describe("names and times", () => {
  it("builds the folder name, with or without a place, and cleans it", async () => {
    const { eventFolderName } = await load();
    expect(eventFolderName("2026-12-12T19:00", "Bowling night", "Pins & Co")).toBe(
      "2026-12-12 Bowling night @ Pins & Co"
    );
    expect(eventFolderName("2026-12-12T19:00", "A/B: test?", null)).toBe("2026-12-12 A B test");
  });

  it("finds the next Toronto midnight, in winter and summer time", async () => {
    const { nextTorontoMidnight } = await load();
    expect(nextTorontoMidnight(new Date("2026-12-20T03:00:00Z")).toISOString()).toBe(
      "2026-12-20T05:00:00.000Z"
    );
    expect(nextTorontoMidnight(new Date("2026-07-10T03:00:00Z")).toISOString()).toBe(
      "2026-07-10T04:00:00.000Z"
    );
  });
});

const doneItem = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  hangouts: [
    {
      id: "h1",
      title: "Bowling night",
      startSlot: "2026-12-12T19:00",
      stops: [
        { type: "COMMUTE", title: "Drive" },
        { type: "LOCATION", title: "Pins & Co" },
      ],
    },
  ],
  ...over,
});

describe("ensureEventFolders", () => {
  it("gives a Done item that has no folder one, saves it and logs it, without announcing", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([doneItem()]);

    expect(await mod.ensureEventFolders()).toBe(1);
    expect(mod.createEventFolder).toHaveBeenCalledWith(
      "parent-folder",
      "2026-12-12 Bowling night @ Pins & Co"
    );
    expect(mod.prisma.bucketItem.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", driveFolderId: null },
      data: { driveFolderId: "f1" },
    });
    expect(mod.logHangoutEvent).toHaveBeenCalledWith(
      expect.objectContaining({ hangoutId: "h1", kind: "lifecycle.folder" })
    );
    expect(mod.postToChannel).not.toHaveBeenCalled();
  });

  it("only looks at Done items without a folder, and a few at a time", async () => {
    const mod = await load();
    await mod.ensureEventFolders(2);
    expect(mod.prisma.bucketItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "DONE", driveFolderId: null }),
        take: 2,
      })
    );
  });

  it("does nothing while Drive or the st-uff folder is not set up", async () => {
    const off = await load(false);
    expect(await off.ensureEventFolders()).toBe(0);
    expect(off.prisma.bucketItem.findMany).not.toHaveBeenCalled();

    vi.stubEnv("DRIVE_ST_UFF_FOLDER_ID", "");
    const noParent = await load();
    expect(await noParent.ensureEventFolders()).toBe(0);
    expect(noParent.prisma.bucketItem.findMany).not.toHaveBeenCalled();
  });

  it("leaves the item alone when Drive cannot make the folder, to try again next pass", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([doneItem()]);
    mod.createEventFolder.mockResolvedValue(null);
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await mod.ensureEventFolders()).toBe(0);
    expect(mod.prisma.bucketItem.updateMany).not.toHaveBeenCalled();
    expect(mod.logHangoutEvent).not.toHaveBeenCalled();
  });

  it("deletes the extra folder when another pass saved one first", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([doneItem()]);
    mod.prisma.bucketItem.updateMany.mockResolvedValue({ count: 0 });

    expect(await mod.ensureEventFolders()).toBe(0);
    expect(mod.deleteFolder).toHaveBeenCalledWith("f1");
    expect(mod.logHangoutEvent).not.toHaveBeenCalled();
  });

  it("skips an item whose hangout has no date to name the folder by", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([
      doneItem({ hangouts: [] }),
      doneItem({ hangouts: [{ id: "h2", title: "x", startSlot: null, stops: [] }] }),
    ]);
    expect(await mod.ensureEventFolders()).toBe(0);
    expect(mod.createEventFolder).not.toHaveBeenCalled();
  });
});

describe("syncDoneSeasons", () => {
  const row = (over: Record<string, unknown>) => ({
    id: "b1",
    season: null,
    seasonYear: null,
    doneAt: null,
    hangouts: [{ startSlot: "2026-10-12T09:00" }],
    ...over,
  });

  it("sets a Done item's season and year from the day its hangout happened", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([row({})]);
    expect(await mod.syncDoneSeasons()).toBe(1);
    expect(mod.prisma.bucketItem.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { season: "FALL", seasonYear: 2026 },
    });
  });

  it("corrects a wrong value, and leaves a right one and an undated item alone", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([
      row({ id: "wrong", season: "SUMMER", seasonYear: 2030 }),
      row({ id: "right", season: "FALL", seasonYear: 2026 }),
      row({ id: "undated", hangouts: [], doneAt: null }),
    ]);
    expect(await mod.syncDoneSeasons()).toBe(1);
    expect(mod.prisma.bucketItem.update).toHaveBeenCalledTimes(1);
    expect(mod.prisma.bucketItem.update).toHaveBeenCalledWith({
      where: { id: "wrong" },
      data: { season: "FALL", seasonYear: 2026 },
    });
  });

  it("falls back to the Toronto day it was marked done when there is no hangout date", async () => {
    const mod = await load();
    // 03:30 UTC on Dec 1 is still the evening of Nov 30 in Toronto: fall, not winter
    mod.prisma.bucketItem.findMany.mockResolvedValue([
      row({ hangouts: [], doneAt: new Date("2026-12-01T03:30:00Z") }),
    ]);
    await mod.syncDoneSeasons();
    expect(mod.prisma.bucketItem.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { season: "FALL", seasonYear: 2026 },
    });
  });
});

describe("finishDueHangouts", () => {
  it("moves an ended hangout's item to Done with a new folder and logs both", async () => {
    const mod = await load();
    mod.prisma.hangout.findMany.mockResolvedValue([hangout()]);

    expect(await mod.finishDueHangouts(NOW)).toBe(1);
    expect(mod.createEventFolder).toHaveBeenCalledWith(
      "parent-folder",
      "2026-12-12 Bowling night @ Pins & Co"
    );
    expect(mod.prisma.bucketItem.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", status: "IN_PLAN" },
      data: {
        status: "DONE",
        doneAt: new Date("2026-12-13T02:30:00Z"),
        // the season and year come from the day it happened, not from anyone's choice
        season: "WINTER",
        seasonYear: 2026,
        driveFolderId: "f1",
      },
    });
    expect(mod.logHangoutEvent.mock.calls.map(([e]) => e.kind)).toEqual([
      "lifecycle.folder",
      "lifecycle.done",
    ]);
  });

  it("leaves a hangout that has not ended, or one already claimed", async () => {
    const mod = await load();
    mod.prisma.hangout.findMany.mockResolvedValue([hangout({ startSlot: "2026-12-20T19:00" })]);
    expect(await mod.finishDueHangouts(NOW)).toBe(0);
    expect(mod.claim).not.toHaveBeenCalled();

    mod.prisma.hangout.findMany.mockResolvedValue([hangout(), hangout({ bucketItemId: null })]);
    mod.claim.mockResolvedValue(false);
    expect(await mod.finishDueHangouts(NOW)).toBe(0);
    expect(mod.createEventFolder).not.toHaveBeenCalled();
  });

  it("gives the claim back and tries again later when the folder cannot be made", async () => {
    const mod = await load();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mod.prisma.hangout.findMany.mockResolvedValue([hangout()]);
    mod.createEventFolder.mockResolvedValue(null);

    expect(await mod.finishDueHangouts(NOW)).toBe(0);
    expect(mod.unclaim).toHaveBeenCalledWith("h1", "done", "finished");
    expect(mod.prisma.bucketItem.updateMany).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("still finishes without a folder when Drive is not set up, or keeps a linked one", async () => {
    const off = await load(false);
    off.prisma.hangout.findMany.mockResolvedValue([hangout()]);
    expect(await off.finishDueHangouts(NOW)).toBe(1);
    expect(off.createEventFolder).not.toHaveBeenCalled();
    expect(off.prisma.bucketItem.updateMany.mock.calls[0][0].data).not.toHaveProperty(
      "driveFolderId"
    );

    const linked = await load();
    linked.prisma.hangout.findMany.mockResolvedValue([
      hangout({ bucketItem: { driveFolderId: "mine" } }),
    ]);
    await linked.finishDueHangouts(NOW);
    expect(linked.createEventFolder).not.toHaveBeenCalled();
    expect(linked.prisma.bucketItem.updateMany.mock.calls[0][0].data.driveFolderId).toBe("mine");
  });

  it("does not count an item someone else already moved", async () => {
    const mod = await load();
    mod.prisma.hangout.findMany.mockResolvedValue([hangout()]);
    mod.prisma.bucketItem.updateMany.mockResolvedValue({ count: 0 });
    expect(await mod.finishDueHangouts(NOW)).toBe(0);
  });

  it("makes no folder without a parent folder configured", async () => {
    vi.stubEnv("DRIVE_ST_UFF_FOLDER_ID", "");
    const mod = await load();
    mod.prisma.hangout.findMany.mockResolvedValue([hangout()]);
    expect(await mod.finishDueHangouts(NOW)).toBe(1);
    expect(mod.createEventFolder).not.toHaveBeenCalled();
  });
});

describe("announcePhotoFolders", () => {
  const item = (doneAt: string) => ({
    doneAt: new Date(doneAt),
    driveFolderId: "f1",
    hangouts: [{ id: "h1", title: "Bowling night", discordThreadId: "t1" }],
  });

  it("waits for the first midnight after the event, then posts the link once", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([item("2026-12-20T03:30:00Z")]);

    expect(await mod.announcePhotoFolders(new Date("2026-12-20T04:30:00Z"))).toBe(0);
    expect(mod.claim).not.toHaveBeenCalled();

    expect(await mod.announcePhotoFolders(new Date("2026-12-20T05:00:00Z"))).toBe(1);
    expect(mod.claim).toHaveBeenCalledWith("h1", "photos", "announced");
    const [channel, message] = mod.postToChannel.mock.calls[0];
    expect(channel).toBe("t1");
    expect(message.content).toContain("https://drive.google.com/drive/folders/f1");
    expect(message.embeds).toEqual([]);
    expect(mod.logBotPost).toHaveBeenCalledWith("h1", expect.any(String), "t1", "m-1");
  });

  it("skips what is claimed or has no hangout, and gives the claim back on a failed post", async () => {
    const mod = await load();
    mod.prisma.bucketItem.findMany.mockResolvedValue([
      { ...item("2026-12-19T03:30:00Z"), hangouts: [] },
      item("2026-12-19T03:30:00Z"),
    ]);
    mod.claim.mockResolvedValueOnce(false);
    expect(await mod.announcePhotoFolders(NOW)).toBe(0);
    expect(mod.postToChannel).not.toHaveBeenCalled();

    mod.postToChannel.mockResolvedValue(null);
    expect(await mod.announcePhotoFolders(NOW)).toBe(0);
    expect(mod.unclaim).toHaveBeenCalledWith("h1", "photos", "announced");
  });
});

describe("remindMissedDeadlines", () => {
  const collecting = [{ id: "h1", title: "Bowling night", discordThreadId: "t1" }];

  it("posts one reminder and logs it", async () => {
    const mod = await load();
    mod.prisma.hangout.findMany.mockResolvedValue(collecting);

    expect(await mod.remindMissedDeadlines("https://tools.test", NOW)).toBe(1);
    expect(mod.claim).toHaveBeenCalledWith("h1", "deadline", "passed");
    expect(mod.postToChannel.mock.calls[0][0]).toBe("t1");
    expect(mod.logHangoutEvent.mock.calls[0][0].kind).toBe("availability.reminder");
  });

  it("skips a claimed one and gives the claim back when the post fails", async () => {
    const mod = await load();
    mod.prisma.hangout.findMany.mockResolvedValue(collecting);
    mod.claim.mockResolvedValueOnce(false);
    expect(await mod.remindMissedDeadlines("https://tools.test", NOW)).toBe(0);

    mod.postToChannel.mockResolvedValue(null);
    expect(await mod.remindMissedDeadlines("https://tools.test", NOW)).toBe(0);
    expect(mod.unclaim).toHaveBeenCalledWith("h1", "deadline", "passed");
    expect(mod.logHangoutEvent).not.toHaveBeenCalled();
  });
});

describe("syncEventFolderName", () => {
  const withFolder = (over: Record<string, unknown> = {}) =>
    hangout({ bucketItem: { driveFolderId: "f1" }, ...over });

  it("renames the folder to the new title and logs it", async () => {
    const ctx = await load();
    ctx.prisma.hangout.findUnique.mockResolvedValue(
      withFolder({ title: "Winter Dinner Catch-Up" })
    );
    expect(await ctx.syncEventFolderName("h1")).toBe("renamed");
    expect(ctx.renameFolder).toHaveBeenCalledWith(
      "f1",
      "2026-12-12 Winter Dinner Catch-Up @ Pins & Co"
    );
    expect(ctx.logHangoutEvent).toHaveBeenCalledOnce();
  });

  it("does nothing without a folder or a start time", async () => {
    const ctx = await load();
    ctx.prisma.hangout.findUnique.mockResolvedValue(hangout());
    expect(await ctx.syncEventFolderName("h1")).toBe("none");
    ctx.prisma.hangout.findUnique.mockResolvedValue(withFolder({ startSlot: null }));
    expect(await ctx.syncEventFolderName("h1")).toBe("none");
    expect(ctx.renameFolder).not.toHaveBeenCalled();
  });

  it("stays quiet when the name already matches or Drive fails", async () => {
    const ctx = await load();
    ctx.prisma.hangout.findUnique.mockResolvedValue(withFolder());
    ctx.renameFolder.mockResolvedValueOnce("same").mockResolvedValueOnce("failed");
    expect(await ctx.syncEventFolderName("h1")).toBe("same");
    expect(await ctx.syncEventFolderName("h1")).toBe("failed");
    expect(ctx.logHangoutEvent).not.toHaveBeenCalled();
  });

  it("notes a missing folder on the timeline and never throws", async () => {
    const ctx = await load();
    ctx.prisma.hangout.findUnique.mockResolvedValue(withFolder());
    ctx.renameFolder.mockResolvedValueOnce("missing");
    expect(await ctx.syncEventFolderName("h1")).toBe("missing");
    expect(ctx.logHangoutEvent).toHaveBeenCalledOnce();
    ctx.prisma.hangout.findUnique.mockRejectedValue(new Error("db down"));
    expect(await ctx.syncEventFolderName("h1")).toBe("failed");
  });
});

describe("pollNewPhotos", () => {
  const item = { driveFolderId: "f1", hangouts: [{ id: "h1" }] };
  const photos = (...ids: string[]) => ({
    state: "ok",
    photos: ids.map((id) => ({ id, name: id })),
  });

  it("logs the files that are not in the last entry, and keeps the whole list as the watermark", async () => {
    const ctx = await load();
    ctx.prisma.bucketItem.findMany.mockResolvedValue([item]);
    ctx.listFolderPhotos.mockResolvedValue(photos("a", "b", "c"));
    ctx.prisma.hangoutEvent.findFirst.mockResolvedValue({ after: { fileIds: ["a"] } });

    expect(await ctx.pollNewPhotos(NOW)).toBe(1);
    expect(ctx.prisma.hangoutEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        hangoutId: "h1",
        kind: "photos.added",
        summary: "2 photos were added to the folder",
        after: { count: 2, fileIds: ["a", "b", "c"] },
      }),
    });
  });

  it("says 'photo was' for one and counts everything when there is no earlier entry", async () => {
    const ctx = await load();
    ctx.prisma.bucketItem.findMany.mockResolvedValue([item]);
    ctx.listFolderPhotos.mockResolvedValue(photos("a"));

    await ctx.pollNewPhotos(NOW);
    expect(ctx.prisma.hangoutEvent.create.mock.calls[0][0].data.summary).toBe(
      "1 photo was added to the folder"
    );
  });

  it("does nothing when nothing is new, the folder cannot be read, or Drive is off", async () => {
    const ctx = await load();
    ctx.prisma.bucketItem.findMany.mockResolvedValue([item, { ...item, hangouts: [] }]);
    ctx.prisma.hangoutEvent.findFirst.mockResolvedValue({ after: { fileIds: ["a"] } });
    ctx.listFolderPhotos.mockResolvedValueOnce(photos("a"));
    expect(await ctx.pollNewPhotos(NOW)).toBe(0);

    ctx.prisma.bucketItem.findMany.mockResolvedValue([item]);
    ctx.listFolderPhotos.mockResolvedValue({ state: "error" });
    expect(await ctx.pollNewPhotos(NOW)).toBe(0);
    expect(ctx.prisma.hangoutEvent.create).not.toHaveBeenCalled();

    const off = await load(false);
    expect(await off.pollNewPhotos(NOW)).toBe(0);
    expect(off.prisma.bucketItem.findMany).not.toHaveBeenCalled();
  });

  it("skips a batch another tick already claimed, and gives the claim back when logging fails", async () => {
    const ctx = await load();
    ctx.prisma.bucketItem.findMany.mockResolvedValue([item]);
    ctx.listFolderPhotos.mockResolvedValue(photos("a"));

    ctx.claim.mockResolvedValueOnce(false);
    expect(await ctx.pollNewPhotos(NOW)).toBe(0);
    expect(ctx.prisma.hangoutEvent.create).not.toHaveBeenCalled();

    ctx.prisma.hangoutEvent.create.mockRejectedValue(new Error("db down"));
    expect(await ctx.pollNewPhotos(NOW)).toBe(0);
    expect(ctx.unclaim).toHaveBeenCalledWith("h1", "photos-added", expect.any(String));
  });
});
