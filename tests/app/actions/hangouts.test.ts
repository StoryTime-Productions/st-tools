import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const HANGOUT_ID = "22222222-2222-4222-8222-222222222222";
const ITEM_ID = "66666666-6666-4666-8666-666666666666";
const THREAD = "https://discord.com/channels/123/456";
const admin = { id: "33333333-3333-4333-8333-333333333333", role: "ADMIN" };
const member = { id: "44444444-4444-4444-8444-444444444444", role: "MEMBER" };

type Locate = typeof import("@/lib/tomtom").locateAddress;

async function loadModule() {
  const revalidatePath = vi.fn();
  const getCurrentUser = vi.fn().mockResolvedValue(admin);
  const prisma = {
    hangout: {
      create: vi.fn().mockResolvedValue({ id: HANGOUT_ID }),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findFirst: vi.fn().mockResolvedValue({ stops: [{ position: 2 }] }),
      findUnique: vi.fn().mockResolvedValue({
        status: "COLLECTING",
        availabilityDates: ["2026-10-03"],
        windowStartHour: 10,
        windowEndHour: 11,
      }),
    },
    hangoutEvent: {
      create: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    },
    hangoutAvailability: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      upsert: vi.fn(),
    },
    hangoutStop: {
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findFirst: vi.fn(),
    },
    hangoutCar: { deleteMany: vi.fn() },
    hangoutCostShare: { deleteMany: vi.fn() },
    hangoutCost: { findFirst: vi.fn() },
    hangoutPassenger: { deleteMany: vi.fn() },
    hangoutTransit: { deleteMany: vi.fn() },
    hangoutAttendee: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    hangoutGuest: { deleteMany: vi.fn(), createMany: vi.fn() },
    bucketItem: {
      findUnique: vi.fn().mockResolvedValue({ title: "Beach trip" }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({
        id: "77777777-7777-4777-8777-777777777777",
        name: "Sam",
        email: "sam@x.test",
      }),
    },
    hangoutIdea: {
      findFirst: vi.fn().mockResolvedValue({
        title: "Karaoke",
        details: "Friday?",
        proposerDiscordId: "d1",
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (arg: ((tx: typeof prisma) => Promise<unknown>) | Promise<unknown>[]) =>
      typeof arg === "function" ? arg(prisma) : Promise.all(arg)
  );
  const locateAddress = vi.fn<Locate>(async (address, previous) =>
    !address
      ? { address: null, lat: null, lon: null }
      : address === previous
        ? null
        : { address, lat: null, lon: null }
  );
  vi.doMock("@/lib/tomtom", () => ({ locateAddress }));
  const recomputeRoutes = vi.fn();
  vi.doMock("@/lib/routes", () => ({ recomputeRoutes }));
  const resplitCosts = vi.fn();
  vi.doMock("@/lib/cost-shares", () => ({ resplitCosts }));
  const uploadCover = vi.fn();
  const hangoutEnded = vi.fn().mockResolvedValue(false);
  vi.doMock("@/lib/hangouts", () => ({ hangoutEnded }));
  const announceHangout = vi.fn();
  const announceCancel = vi.fn();
  const announceLockIn = vi.fn();
  const queueUpdate = vi.fn();
  vi.doMock("@/lib/hangout-updates", () => ({ announceCancel, announceLockIn, queueUpdate }));
  const renameHangoutThread = vi.fn();
  const refreshAnnouncement = vi.fn();
  vi.doMock("@/lib/hangout-discord", () => ({
    announceHangout,
    renameHangoutThread,
    refreshAnnouncement,
  }));
  vi.doMock("next/cache", () => ({ revalidatePath }));
  vi.doMock("@/lib/get-current-user", () => ({ getCurrentUser }));
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/cover-upload", () => ({ uploadCover }));
  const actions = await import("@/app/actions/hangouts");
  return {
    ...actions,
    revalidatePath,
    getCurrentUser,
    prisma,
    uploadCover,
    locateAddress,
    recomputeRoutes,
    resplitCosts,
    hangoutEnded,
    announceHangout,
    renameHangoutThread,
    refreshAnnouncement,
    announceCancel,
    announceLockIn,
    queueUpdate,
  };
}

describe("hangout actions", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("creates a hangout and revalidates the hub", async () => {
    const mod = await loadModule();

    await expect(
      mod.createHangoutAction({
        title: "  Beach day ",
        description: "",
        discordThreadUrl: THREAD,
        bucketItemId: ITEM_ID,
      })
    ).resolves.toEqual({ success: true, hangoutId: HANGOUT_ID });
    expect(mod.prisma.bucketItem.updateMany).toHaveBeenCalledWith({
      where: { id: ITEM_ID, status: "TODO" },
      data: { status: "IN_PLAN" },
    });
    expect(mod.prisma.hangout.create).toHaveBeenCalledWith({
      data: {
        title: "Beach day",
        description: null,
        discordThreadUrl: THREAD,
        bucketItemId: ITEM_ID,
      },
      select: { id: true },
    });
    expect(mod.announceHangout).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.revalidatePath).toHaveBeenCalledWith("/hub");
    expect(mod.revalidatePath).toHaveBeenCalledWith(`/hub/hangouts/${HANGOUT_ID}`);
  });

  it("only makes a hangout from a To do item that still exists", async () => {
    const mod = await loadModule();
    const values = { title: "Beach", description: null, discordThreadUrl: null };

    await expect(mod.createHangoutAction({ ...values, bucketItemId: "nope" })).resolves.toEqual({
      error: "Pick a bucket-list item",
    });

    mod.prisma.bucketItem.findUnique.mockResolvedValueOnce(null);
    await expect(mod.createHangoutAction({ ...values, bucketItemId: ITEM_ID })).resolves.toEqual({
      error: "That bucket-list item no longer exists.",
    });

    mod.prisma.bucketItem.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(mod.createHangoutAction({ ...values, bucketItemId: ITEM_ID })).resolves.toEqual({
      error: "That item is already planned or done.",
    });
    expect(mod.prisma.hangout.create).not.toHaveBeenCalled();

    mod.prisma.$transaction.mockRejectedValueOnce(new Error("db down"));
    await expect(mod.createHangoutAction({ ...values, bucketItemId: ITEM_ID })).rejects.toThrow(
      "db down"
    );
  });

  it("rejects bad input and non-admins", async () => {
    const mod = await loadModule();

    await expect(
      mod.createHangoutAction({
        title: " ",
        description: null,
        discordThreadUrl: null,
        bucketItemId: ITEM_ID,
      })
    ).resolves.toEqual({ error: "Title is required" });
    await expect(
      mod.createHangoutAction({
        title: "Beach",
        description: null,
        discordThreadUrl: "https://example.com/x",
        bucketItemId: ITEM_ID,
      })
    ).resolves.toEqual({ error: "Thread link must be a discord.com/channels/... link" });

    mod.getCurrentUser.mockResolvedValue(member);
    const forbidden = { error: "Forbidden: Admin access required" };
    await expect(
      mod.createHangoutAction({
        title: "Beach",
        description: null,
        discordThreadUrl: null,
        bucketItemId: ITEM_ID,
      })
    ).resolves.toEqual(forbidden);
    await expect(
      mod.updateHangoutAction({
        hangoutId: HANGOUT_ID,
        title: "Beach",
        description: null,
        discordThreadUrl: null,
      })
    ).resolves.toEqual(forbidden);
    await expect(mod.cancelHangoutAction(HANGOUT_ID)).resolves.toEqual(forbidden);
    await expect(mod.setHangoutCoverUrlAction(HANGOUT_ID, null)).resolves.toEqual(forbidden);
    await expect(mod.uploadHangoutCoverAction(new FormData())).resolves.toEqual(forbidden);
    expect(mod.prisma.hangout.create).not.toHaveBeenCalled();
    expect(mod.prisma.hangout.updateMany).not.toHaveBeenCalled();
  });

  it("updates and cancels a hangout", async () => {
    const mod = await loadModule();

    await expect(
      mod.updateHangoutAction({
        hangoutId: HANGOUT_ID,
        title: "Beach day",
        description: " Bring sunscreen ",
        discordThreadUrl: "https://ptb.discord.com/channels/1/2/3",
      })
    ).resolves.toEqual({ success: true });
    expect(mod.prisma.hangout.updateMany).toHaveBeenCalledWith({
      where: { id: HANGOUT_ID },
      data: {
        title: "Beach day",
        description: "Bring sunscreen",
        discordThreadUrl: "https://ptb.discord.com/channels/1/2/3",
      },
    });

    await expect(mod.cancelHangoutAction(HANGOUT_ID)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangout.updateMany).toHaveBeenLastCalledWith({
      where: { id: HANGOUT_ID },
      data: { status: "CANCELLED" },
    });
    expect(mod.prisma.bucketItem.updateMany).toHaveBeenLastCalledWith({
      where: { hangouts: { some: { id: HANGOUT_ID } }, status: "IN_PLAN" },
      data: { status: "TODO" },
    });
    expect(mod.announceCancel).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.refreshAnnouncement).toHaveBeenCalledWith(HANGOUT_ID);
    mod.announceCancel.mockClear();
    await expect(mod.cancelHangoutAction("bad")).resolves.toHaveProperty("error");

    mod.prisma.hangout.updateMany.mockResolvedValue({ count: 0 });
    const missing = { error: "Hangout not found" };
    await expect(mod.cancelHangoutAction(HANGOUT_ID)).resolves.toEqual(missing);
    expect(mod.announceCancel).toHaveBeenCalledTimes(0);
    await expect(
      mod.updateHangoutAction({
        hangoutId: HANGOUT_ID,
        title: "Beach",
        description: null,
        discordThreadUrl: null,
      })
    ).resolves.toEqual(missing);
    await expect(
      mod.updateHangoutAction({
        hangoutId: "bad",
        title: "Beach",
        description: null,
        discordThreadUrl: null,
      })
    ).resolves.toHaveProperty("error");
  });

  it("sets, clears and uploads the cover", async () => {
    const mod = await loadModule();

    await expect(
      mod.setHangoutCoverUrlAction(HANGOUT_ID, "https://example.com/c.png")
    ).resolves.toEqual({ success: true });
    expect(mod.prisma.hangout.updateMany).toHaveBeenLastCalledWith({
      where: { id: HANGOUT_ID },
      data: { coverImageUrl: "https://example.com/c.png" },
    });
    await expect(mod.setHangoutCoverUrlAction(HANGOUT_ID, "ftp://x")).resolves.toHaveProperty(
      "error"
    );

    const form = new FormData();
    form.set("hangoutId", "bad");
    await expect(mod.uploadHangoutCoverAction(form)).resolves.toEqual({
      error: "Invalid hangout",
    });

    form.set("hangoutId", HANGOUT_ID);
    mod.uploadCover.mockResolvedValueOnce({ error: "No file provided" });
    await expect(mod.uploadHangoutCoverAction(form)).resolves.toEqual({
      error: "No file provided",
    });

    mod.uploadCover.mockResolvedValueOnce({ url: "https://cdn/c.png?v=1" });
    await expect(mod.uploadHangoutCoverAction(form)).resolves.toEqual({ success: true });
    expect(mod.uploadCover).toHaveBeenLastCalledWith(
      null,
      `${admin.id}/hangout-covers/${HANGOUT_ID}`
    );
    expect(mod.prisma.hangout.updateMany).toHaveBeenLastCalledWith({
      where: { id: HANGOUT_ID },
      data: { coverImageUrl: "https://cdn/c.png?v=1" },
    });

    mod.prisma.hangout.updateMany.mockResolvedValue({ count: 0 });
    await expect(mod.setHangoutCoverUrlAction(HANGOUT_ID, null)).resolves.toEqual({
      error: "Hangout not found",
    });
  });

  it("saves the availability setup with a deduplicated, sorted date list", async () => {
    const mod = await loadModule();
    const setup = {
      hangoutId: HANGOUT_ID,
      dates: ["2026-10-04", "2026-10-03", "2026-10-04"],
      startHour: 10,
      endHour: 18,
      deadline: "2026-10-02T18:00",
    };

    await expect(mod.setAvailabilitySetupAction(setup)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangout.updateMany).toHaveBeenCalledWith({
      where: { id: HANGOUT_ID, status: "COLLECTING" },
      data: {
        availabilityDates: ["2026-10-03", "2026-10-04"],
        windowStartHour: 10,
        windowEndHour: 18,
        availabilityDeadline: new Date("2026-10-02T22:00:00Z"),
      },
    });

    await mod.setAvailabilitySetupAction({ ...setup, deadline: null });
    expect(mod.prisma.hangout.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ availabilityDeadline: null }),
      })
    );

    const invalid: Array<[typeof setup, string]> = [
      [{ ...setup, dates: [] }, "Pick at least one date"],
      [{ ...setup, dates: ["2026-13-45"] }, "Invalid date"],
      [{ ...setup, dates: ["Oct 3"] }, "Dates must look like 2026-10-03"],
      [{ ...setup, startHour: 18, endHour: 18 }, "End time must be after the start time"],
      [{ ...setup, deadline: "2026-10-02" }, "Deadline needs a date and time"],
    ];
    for (const [values, error] of invalid) {
      await expect(mod.setAvailabilitySetupAction(values)).resolves.toEqual({ error });
    }

    mod.prisma.hangout.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(mod.setAvailabilitySetupAction(setup)).resolves.toEqual({
      error: "Hangout not found or no longer collecting availability",
    });

    mod.getCurrentUser.mockResolvedValue(member);
    await expect(mod.setAvailabilitySetupAction(setup)).resolves.toEqual({
      error: "Forbidden: Admin access required",
    });
  });

  it("asks before a narrower setup drops answers, then trims them", async () => {
    const mod = await loadModule();
    const setup = {
      hangoutId: HANGOUT_ID,
      dates: ["2026-10-03"],
      startHour: 10,
      endHour: 11,
      deadline: null,
    };
    mod.prisma.hangoutAvailability.findMany.mockResolvedValue([
      { userId: member.id, slots: ["2026-10-03T10:00", "2026-10-04T10:00"] },
      { userId: admin.id, slots: ["2026-10-03T11:00"] },
      { userId: "kept", slots: ["2026-10-03T10:30"] },
    ]);

    await expect(mod.setAvailabilitySetupAction(setup)).resolves.toEqual({ confirmDrop: 2 });
    expect(mod.prisma.hangout.updateMany).not.toHaveBeenCalled();

    await expect(mod.setAvailabilitySetupAction(setup, true)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangoutAvailability.update).toHaveBeenCalledWith({
      where: { hangoutId_userId: { hangoutId: HANGOUT_ID, userId: member.id } },
      data: { slots: ["2026-10-03T10:00"] },
    });
    expect(mod.prisma.hangoutAvailability.delete).toHaveBeenCalledWith({
      where: { hangoutId_userId: { hangoutId: HANGOUT_ID, userId: admin.id } },
    });
    expect(mod.prisma.hangoutAvailability.update).toHaveBeenCalledTimes(1);

    mod.prisma.hangout.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(mod.setAvailabilitySetupAction(setup, true)).resolves.toEqual({
      error: "Hangout not found or no longer collecting availability",
    });
    expect(mod.prisma.hangoutAvailability.delete).toHaveBeenCalledTimes(1);
  });

  it("saves a member's own slots inside the setup", async () => {
    const mod = await loadModule();
    mod.getCurrentUser.mockResolvedValue(member);
    const where = { hangoutId: HANGOUT_ID, userId: member.id };

    await expect(
      mod.saveAvailabilityAction({
        hangoutId: HANGOUT_ID,
        slots: ["2026-10-03T10:30", "2026-10-03T10:00", "2026-10-03T10:30", "2026-10-03T11:00"],
      })
    ).resolves.toEqual({ success: true });
    expect(mod.prisma.hangoutAvailability.upsert).toHaveBeenCalledWith({
      where: { hangoutId_userId: where },
      create: { ...where, slots: ["2026-10-03T10:00", "2026-10-03T10:30"] },
      update: { slots: ["2026-10-03T10:00", "2026-10-03T10:30"] },
    });
    expect(mod.revalidatePath).toHaveBeenCalledWith(`/hub/hangouts/${HANGOUT_ID}`);

    await mod.saveAvailabilityAction({ hangoutId: HANGOUT_ID, slots: ["2026-10-05T10:00"] });
    expect(mod.prisma.hangoutAvailability.deleteMany).toHaveBeenCalledWith({ where });

    mod.prisma.hangout.findUnique.mockResolvedValueOnce({ status: "SCHEDULED" });
    await expect(mod.saveAvailabilityAction({ hangoutId: HANGOUT_ID, slots: [] })).resolves.toEqual(
      { error: "Hangout not found or no longer collecting availability" }
    );
    await expect(mod.saveAvailabilityAction({ hangoutId: "nope", slots: [] })).resolves.toEqual({
      error: "Invalid availability",
    });

    mod.getCurrentUser.mockResolvedValue(null);
    await expect(mod.saveAvailabilityAction({ hangoutId: HANGOUT_ID, slots: [] })).resolves.toEqual(
      { error: "Unauthorized" }
    );
  });

  it("locks in a top option and seeds Going / Maybe", async () => {
    const mod = await loadModule();
    mod.prisma.hangout.findUnique.mockResolvedValue({
      status: "COLLECTING",
      availabilityDates: ["2026-10-03"],
      windowStartHour: 10,
      windowEndHour: 11,
      availability: [
        { userId: admin.id, slots: ["2026-10-03T10:00", "2026-10-03T10:30"] },
        { userId: member.id, slots: ["2026-10-03T10:30"] },
      ],
    });

    await expect(
      mod.lockInHangoutAction({ hangoutId: HANGOUT_ID, slot: "2026-10-03T10:00" })
    ).resolves.toEqual({ success: true });
    expect(mod.prisma.hangout.updateMany).toHaveBeenCalledWith({
      where: { id: HANGOUT_ID, status: "COLLECTING" },
      data: { status: "SCHEDULED", startSlot: "2026-10-03T10:00" },
    });
    expect(mod.prisma.hangoutAttendee.createMany).toHaveBeenCalledWith({
      data: [
        { hangoutId: HANGOUT_ID, userId: admin.id, status: "GOING" },
        { hangoutId: HANGOUT_ID, userId: member.id, status: "MAYBE" },
      ],
    });
    expect(mod.resplitCosts).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.renameHangoutThread).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.announceLockIn).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.refreshAnnouncement).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.revalidatePath).toHaveBeenCalledWith(`/hub/hangouts/${HANGOUT_ID}`);

    await expect(
      mod.lockInHangoutAction({ hangoutId: HANGOUT_ID, slot: "2026-10-03T10:15" })
    ).resolves.toEqual({ error: "That time is no longer a top option" });

    mod.prisma.hangout.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      mod.lockInHangoutAction({ hangoutId: HANGOUT_ID, slot: "2026-10-03T10:30" })
    ).resolves.toEqual({ error: "Hangout not found or no longer collecting availability" });

    mod.prisma.hangout.findUnique.mockResolvedValue({ status: "SCHEDULED" });
    await expect(
      mod.lockInHangoutAction({ hangoutId: HANGOUT_ID, slot: "2026-10-03T10:00" })
    ).resolves.toEqual({ error: "Hangout not found or no longer collecting availability" });
    await expect(mod.lockInHangoutAction({ hangoutId: HANGOUT_ID, slot: "soon" })).resolves.toEqual(
      { error: "Invalid time" }
    );

    mod.getCurrentUser.mockResolvedValue(member);
    await expect(
      mod.lockInHangoutAction({ hangoutId: HANGOUT_ID, slot: "2026-10-03T10:00" })
    ).resolves.toEqual({ error: "Forbidden: Admin access required" });
  });

  it("reopens a scheduled hangout and clears attendance", async () => {
    const mod = await loadModule();

    await expect(mod.reopenAvailabilityAction(HANGOUT_ID)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangout.updateMany).toHaveBeenCalledWith({
      where: { id: HANGOUT_ID, status: "SCHEDULED" },
      data: { status: "COLLECTING", startSlot: null, stopRoute: Prisma.DbNull },
    });
    expect(mod.prisma.hangoutAttendee.deleteMany).toHaveBeenCalledWith({
      where: { hangoutId: HANGOUT_ID },
    });
    expect(mod.prisma.hangoutCar.deleteMany).toHaveBeenCalledWith({
      where: { hangoutId: HANGOUT_ID },
    });
    expect(mod.prisma.hangoutCostShare.deleteMany).toHaveBeenCalledWith({
      where: { cost: { hangoutId: HANGOUT_ID } },
    });
    expect(mod.refreshAnnouncement).toHaveBeenCalledWith(HANGOUT_ID);
    mod.refreshAnnouncement.mockClear();

    mod.prisma.hangout.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(mod.reopenAvailabilityAction(HANGOUT_ID)).resolves.toEqual({
      error: "Hangout not found or not scheduled",
    });
    expect(mod.refreshAnnouncement).not.toHaveBeenCalled();
    await expect(mod.reopenAvailabilityAction("nope")).resolves.toHaveProperty("error");

    mod.getCurrentUser.mockResolvedValue(member);
    await expect(mod.reopenAvailabilityAction(HANGOUT_ID)).resolves.toEqual({
      error: "Forbidden: Admin access required",
    });
  });

  it("freezes attendance, reopening and itinerary edits once the hangout has ended", async () => {
    const mod = await loadModule();
    mod.hangoutEnded.mockResolvedValue(true);
    mod.prisma.hangout.findUnique.mockResolvedValue({ status: "SCHEDULED" });
    mod.prisma.hangout.findFirst.mockResolvedValue({ stops: [] });
    mod.prisma.hangoutStop.findFirst.mockResolvedValue({
      id: STOP_ID,
      hangoutId: HANGOUT_ID,
      position: 1,
      address: null,
    });
    const ended = { error: "This hangout has already ended" };

    mod.getCurrentUser.mockResolvedValue(member);
    await expect(
      mod.setAttendanceAction({ hangoutId: HANGOUT_ID, status: "GOING" })
    ).resolves.toEqual(ended);

    mod.getCurrentUser.mockResolvedValue(admin);
    for (const result of [
      mod.reopenAvailabilityAction(HANGOUT_ID),
      mod.addStopAction(HANGOUT_ID, stopValues),
      mod.updateStopAction(STOP_ID, stopValues),
      mod.deleteStopAction(STOP_ID),
      mod.moveStopAction(STOP_ID, 1),
    ]) {
      await expect(result).resolves.toEqual(ended);
    }
    expect(mod.prisma.hangoutAttendee.upsert).not.toHaveBeenCalled();
    expect(mod.prisma.hangoutStop.delete).not.toHaveBeenCalled();
  });

  it("sets the caller's own attendance on a scheduled hangout", async () => {
    const mod = await loadModule();
    mod.getCurrentUser.mockResolvedValue(member);
    mod.prisma.hangout.findUnique.mockResolvedValue({ status: "SCHEDULED" });
    const key = { hangoutId: HANGOUT_ID, userId: member.id };

    await expect(
      mod.setAttendanceAction({ hangoutId: HANGOUT_ID, status: "NOT_GOING" })
    ).resolves.toEqual({ success: true });
    expect(mod.prisma.hangoutAttendee.upsert).toHaveBeenCalledWith({
      where: { hangoutId_userId: key },
      create: { ...key, status: "NOT_GOING" },
      update: { status: "NOT_GOING" },
    });
    expect(mod.resplitCosts).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.revalidatePath).toHaveBeenCalledWith(`/hub/hangouts/${HANGOUT_ID}`);
    expect(mod.prisma.hangoutPassenger.deleteMany).toHaveBeenCalledWith({
      where: { hangoutId: HANGOUT_ID, OR: [{ userId: member.id }, { viaUserId: member.id }] },
    });
    expect(mod.prisma.hangoutTransit.deleteMany).toHaveBeenCalledWith({ where: key });
    expect(mod.prisma.hangoutCar.deleteMany).toHaveBeenCalledWith({
      where: { hangoutId: HANGOUT_ID, driverId: member.id },
    });

    expect(mod.recomputeRoutes).toHaveBeenCalledWith(HANGOUT_ID);

    mod.prisma.hangoutPassenger.deleteMany.mockClear();
    mod.recomputeRoutes.mockClear();
    await mod.setAttendanceAction({ hangoutId: HANGOUT_ID, status: "GOING" });
    expect(mod.prisma.hangoutPassenger.deleteMany).not.toHaveBeenCalled();
    expect(mod.recomputeRoutes).not.toHaveBeenCalled();

    mod.prisma.hangout.findUnique.mockResolvedValue({ status: "COLLECTING" });
    await expect(
      mod.setAttendanceAction({ hangoutId: HANGOUT_ID, status: "GOING" })
    ).resolves.toEqual({ error: "Hangout is not scheduled" });
    await expect(
      mod.setAttendanceAction({ hangoutId: HANGOUT_ID, status: "SURE" as "GOING" })
    ).resolves.toEqual({ error: "Invalid attendance" });

    mod.getCurrentUser.mockResolvedValue(null);
    await expect(
      mod.setAttendanceAction({ hangoutId: HANGOUT_ID, status: "GOING" })
    ).resolves.toEqual({ error: "Unauthorized" });
  });

  const STOP_ID = "66666666-6666-4666-8666-666666666666";
  const stopValues = {
    type: "RESTAURANT" as const,
    title: " Dinner ",
    address: "290 bremner",
    durationMinutes: 90,
    arriveBy: "1T20:00",
    notes: "",
    bring: " ID ",
    cashCents: 2500,
  };
  const NO_MATCH = "Couldn't find that address. Check it and try again.";

  it("adds a geocoded stop at the end of the itinerary", async () => {
    const mod = await loadModule();
    mod.locateAddress.mockResolvedValueOnce({
      address: "290 Bremner Blvd",
      lat: 43.6,
      lon: -79.4,
    });

    await expect(mod.addStopAction(HANGOUT_ID, stopValues)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangout.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: HANGOUT_ID, status: { not: "CANCELLED" } } })
    );
    expect(mod.prisma.hangoutStop.create).toHaveBeenCalledWith({
      data: {
        type: "RESTAURANT",
        title: "Dinner",
        address: "290 Bremner Blvd",
        lat: 43.6,
        lon: -79.4,
        durationMinutes: 90,
        arriveBy: "1T20:00",
        notes: null,
        bring: "ID",
        cashCents: 2500,
        costItemId: null,
        hangoutId: HANGOUT_ID,
        position: 3,
      },
    });
    expect(mod.revalidatePath).toHaveBeenCalledWith(`/hub/hangouts/${HANGOUT_ID}`);
    expect(mod.recomputeRoutes).toHaveBeenCalledWith(HANGOUT_ID);
    expect(mod.queueUpdate).toHaveBeenCalledWith(HANGOUT_ID, "Itinerary", "—", "Added Dinner");

    mod.prisma.hangout.findFirst.mockResolvedValueOnce({ stops: [] });
    await mod.addStopAction(HANGOUT_ID, { ...stopValues, address: null });
    expect(mod.prisma.hangoutStop.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ address: null, lat: null, lon: null, position: 0 }),
    });

    await mod.addStopAction(HANGOUT_ID, stopValues);
    expect(mod.prisma.hangoutStop.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ address: "290 bremner", lat: null, lon: null }),
    });
  });

  it("rejects bad stops, unknown addresses, cancelled hangouts and non-admins", async () => {
    const mod = await loadModule();

    await expect(mod.addStopAction(HANGOUT_ID, { ...stopValues, title: " " })).resolves.toEqual({
      error: "Stop name is required",
    });
    await expect(
      mod.addStopAction(HANGOUT_ID, { ...stopValues, arriveBy: "2026-10-03T20:00" })
    ).resolves.toEqual({ error: "Arrive-by needs a day (1-14) and a time" });
    await expect(mod.addStopAction("nope", stopValues)).resolves.toEqual({
      error: "Hangout not found",
    });

    mod.locateAddress.mockResolvedValueOnce({ error: NO_MATCH });
    await expect(mod.addStopAction(HANGOUT_ID, stopValues)).resolves.toEqual({ error: NO_MATCH });

    mod.prisma.hangout.findFirst.mockResolvedValueOnce(null);
    await expect(mod.addStopAction(HANGOUT_ID, stopValues)).resolves.toEqual({
      error: "Hangout not found or cancelled",
    });
    expect(mod.prisma.hangoutStop.create).not.toHaveBeenCalled();

    mod.getCurrentUser.mockResolvedValue(member);
    for (const result of [
      mod.addStopAction(HANGOUT_ID, stopValues),
      mod.updateStopAction(STOP_ID, stopValues),
      mod.deleteStopAction(STOP_ID),
      mod.moveStopAction(STOP_ID, 1),
    ]) {
      await expect(result).resolves.toEqual({ error: "Forbidden: Admin access required" });
    }
  });

  it("links a stop to a cost item of the same hangout and drops the typed cash", async () => {
    const COST_ID = "77777777-7777-4777-8777-777777777777";
    const mod = await loadModule();
    mod.prisma.hangoutCost.findFirst.mockResolvedValueOnce({ id: COST_ID });

    await expect(
      mod.addStopAction(HANGOUT_ID, { ...stopValues, costItemId: COST_ID })
    ).resolves.toEqual({ success: true });
    expect(mod.prisma.hangoutCost.findFirst).toHaveBeenCalledWith({
      where: { id: COST_ID, hangoutId: HANGOUT_ID },
      select: { id: true },
    });
    expect(mod.prisma.hangoutStop.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ cashCents: null, costItemId: COST_ID }),
    });

    mod.prisma.hangoutCost.findFirst.mockResolvedValueOnce(null);
    await expect(
      mod.addStopAction(HANGOUT_ID, { ...stopValues, costItemId: COST_ID })
    ).resolves.toEqual({ error: "Cost item not found" });

    mod.prisma.hangoutStop.findFirst.mockResolvedValue({
      id: STOP_ID,
      hangoutId: HANGOUT_ID,
      position: 1,
      address: null,
    });
    mod.prisma.hangoutCost.findFirst.mockResolvedValueOnce(null);
    await expect(
      mod.updateStopAction(STOP_ID, { ...stopValues, costItemId: COST_ID })
    ).resolves.toEqual({ error: "Cost item not found" });
  });

  it("updates a stop and only re-geocodes a changed address", async () => {
    const mod = await loadModule();
    const stop = {
      id: STOP_ID,
      hangoutId: HANGOUT_ID,
      position: 1,
      address: "290 bremner",
      title: "Dinner",
    };
    mod.prisma.hangoutStop.findFirst.mockResolvedValue(stop);

    await expect(mod.updateStopAction(STOP_ID, stopValues)).resolves.toEqual({ success: true });
    expect(mod.locateAddress).toHaveBeenCalledWith("290 bremner", "290 bremner");
    expect(mod.prisma.hangoutStop.update).toHaveBeenCalledWith({
      where: { id: STOP_ID },
      data: expect.objectContaining({ title: "Dinner", address: "290 bremner" }),
    });
    expect(mod.prisma.hangoutStop.update.mock.calls[0][0].data).not.toHaveProperty("lat");
    expect(mod.queueUpdate).toHaveBeenLastCalledWith(
      HANGOUT_ID,
      "Itinerary",
      "Dinner",
      "details changed"
    );
    await mod.updateStopAction(STOP_ID, { ...stopValues, title: "Late supper" });
    expect(mod.queueUpdate).toHaveBeenLastCalledWith(
      HANGOUT_ID,
      "Itinerary",
      "Dinner",
      "Late supper"
    );

    mod.locateAddress.mockResolvedValueOnce({ error: NO_MATCH });
    await expect(
      mod.updateStopAction(STOP_ID, { ...stopValues, address: "zzqq" })
    ).resolves.toEqual({ error: NO_MATCH });
    await expect(mod.updateStopAction(STOP_ID, { ...stopValues, title: "" })).resolves.toEqual({
      error: "Stop name is required",
    });

    mod.prisma.hangoutStop.findFirst.mockResolvedValue(null);
    await expect(mod.updateStopAction(STOP_ID, stopValues)).resolves.toEqual({
      error: "Stop not found or hangout cancelled",
    });
    await expect(mod.updateStopAction("nope", stopValues)).resolves.toEqual({
      error: "Stop not found or hangout cancelled",
    });
  });

  it("deletes stops and swaps positions with the neighbour when moving", async () => {
    const mod = await loadModule();
    const stop = {
      id: STOP_ID,
      hangoutId: HANGOUT_ID,
      position: 1,
      address: null,
      title: "Dinner",
    };
    mod.prisma.hangoutStop.findFirst.mockResolvedValue(stop);

    await expect(mod.deleteStopAction(STOP_ID)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangoutStop.delete).toHaveBeenCalledWith({ where: { id: STOP_ID } });
    expect(mod.queueUpdate).toHaveBeenLastCalledWith(HANGOUT_ID, "Itinerary", "Dinner", "removed");
    expect(mod.recomputeRoutes).toHaveBeenCalledWith(HANGOUT_ID);

    mod.prisma.hangoutStop.findFirst
      .mockResolvedValueOnce(stop)
      .mockResolvedValueOnce({ id: "s0", position: 0 });
    await expect(mod.moveStopAction(STOP_ID, -1)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangoutStop.findFirst).toHaveBeenLastCalledWith({
      where: { hangoutId: HANGOUT_ID, position: { lt: 1 } },
      orderBy: { position: "desc" },
      select: { id: true, position: true },
    });
    expect(mod.prisma.hangoutStop.update).toHaveBeenCalledWith({
      where: { id: STOP_ID },
      data: { position: 0 },
    });
    expect(mod.prisma.hangoutStop.update).toHaveBeenCalledWith({
      where: { id: "s0" },
      data: { position: 1 },
    });

    expect(mod.queueUpdate).toHaveBeenLastCalledWith(HANGOUT_ID, "Itinerary", "Dinner", "moved up");
    mod.prisma.hangoutStop.update.mockClear();
    mod.prisma.hangoutStop.findFirst.mockResolvedValueOnce(stop).mockResolvedValueOnce(null);
    await expect(mod.moveStopAction(STOP_ID, 1)).resolves.toEqual({ success: true });
    expect(mod.prisma.hangoutStop.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { hangoutId: HANGOUT_ID, position: { gt: 1 } } })
    );
    expect(mod.prisma.hangoutStop.update).not.toHaveBeenCalled();
    mod.queueUpdate.mockClear();
    mod.prisma.hangoutStop.findFirst
      .mockResolvedValueOnce(stop)
      .mockResolvedValueOnce({ id: "s2", position: 2 });
    await mod.moveStopAction(STOP_ID, 1);
    expect(mod.queueUpdate).toHaveBeenCalledWith(HANGOUT_ID, "Itinerary", "Dinner", "moved down");

    mod.prisma.hangoutStop.findFirst.mockResolvedValue(null);
    await expect(mod.deleteStopAction(STOP_ID)).resolves.toEqual({
      error: "Stop not found or hangout cancelled",
    });
    await expect(mod.moveStopAction(STOP_ID, 1)).resolves.toEqual({
      error: "Stop not found or hangout cancelled",
    });
  });
});

describe("updatePastEventAction", () => {
  const SAM = "77777777-7777-4777-8777-777777777777";
  const ANN = "88888888-8888-4888-8888-888888888888";
  const BOB = "99999999-9999-4999-8999-999999999999";
  const STOP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const finished = (over: Record<string, unknown> = {}) => ({
    status: "DONE",
    hangouts: [
      {
        id: HANGOUT_ID,
        description: "Old line",
        stops: [
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            type: "COMMUTE",
            title: "Drive",
            position: 0,
          },
          { id: STOP, type: "LOCATION", title: "Old cinema", position: 1 },
        ],
        attendees: [
          { userId: SAM, status: "GOING", user: { name: "Sam", email: "sam@x.test" } },
          { userId: BOB, status: "GOING", user: { name: "Bob", email: "bob@x.test" } },
        ],
        guests: [
          { id: "g1", name: "Denmar" },
          { id: "g2", name: "Robin" },
        ],
      },
    ],
    ...over,
  });
  const input = (over: Record<string, unknown> = {}) => ({
    itemId: ITEM_ID,
    place: "Cavendish Cinestarz Deluxe",
    description: "Movie night",
    memberIds: [SAM, ANN],
    guests: ["denmar", "Tracey"],
    ...over,
  });
  async function setup(item: unknown = finished()) {
    const mod = await loadModule();
    mod.prisma.bucketItem.findUnique.mockResolvedValue(item);
    mod.prisma.user.findMany.mockResolvedValue([
      { id: SAM, name: "Sam", email: "sam@x.test" },
      { id: ANN, name: null, email: "ann@x.test" },
    ]);
    return mod;
  }

  beforeEach(() => vi.resetModules());

  it("fixes the place, the line and who came, quietly, and logs one timeline entry", async () => {
    const mod = await setup();
    await expect(mod.updatePastEventAction(input())).resolves.toEqual({ success: true });

    expect(mod.prisma.hangout.update).toHaveBeenCalledWith({
      where: { id: HANGOUT_ID },
      data: { description: "Movie night" },
    });
    // the old place is renamed and its address cleared; the commute is left alone
    expect(mod.prisma.hangoutStop.update).toHaveBeenCalledWith({
      where: { id: STOP },
      data: { title: "Cavendish Cinestarz Deluxe", address: null },
    });
    expect(mod.prisma.hangoutStop.create).not.toHaveBeenCalled();
    // ticked members are Going, the one left out is Not going (the row stays)
    expect(mod.prisma.hangoutAttendee.upsert).toHaveBeenCalledWith({
      where: { hangoutId_userId: { hangoutId: HANGOUT_ID, userId: ANN } },
      create: { hangoutId: HANGOUT_ID, userId: ANN, status: "GOING" },
      update: { status: "GOING" },
    });
    expect(mod.prisma.hangoutAttendee.updateMany).toHaveBeenCalledWith({
      where: { hangoutId: HANGOUT_ID, userId: { in: [BOB] } },
      data: { status: "NOT_GOING" },
    });
    // guests match by name ignoring case: Denmar stays, Robin goes, Tracey is new
    expect(mod.prisma.hangoutGuest.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["g2"] } },
    });
    expect(mod.prisma.hangoutGuest.createMany).toHaveBeenCalledWith({
      data: [{ hangoutId: HANGOUT_ID, name: "Tracey" }],
    });

    expect(mod.prisma.hangoutEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        hangoutId: HANGOUT_ID,
        actorId: admin.id,
        kind: "details.edited",
        before: {
          place: "Old cinema",
          description: "Old line",
          with: "Sam, Bob",
          guests: "Denmar, Robin",
        },
        after: {
          place: "Cavendish Cinestarz Deluxe",
          description: "Movie night",
          with: "Sam, ann@x.test",
          guests: "denmar, Tracey",
        },
      }),
    });
    // the event is over: nothing goes to Discord
    expect(mod.queueUpdate).not.toHaveBeenCalled();
    expect(mod.announceHangout).not.toHaveBeenCalled();
    expect(mod.refreshAnnouncement).not.toHaveBeenCalled();
    expect(mod.revalidatePath).toHaveBeenCalledWith("/bucket-list");
    expect(mod.revalidatePath).toHaveBeenCalledWith("/hub");
  });

  it("adds the place as a stop after the existing ones when the event has none", async () => {
    const item = finished();
    item.hangouts[0].stops = [
      { id: "s0", type: "COMMUTE", title: "Drive", position: 0 },
      { id: "s1", type: "COMMUTE", title: "Walk", position: 4 },
    ];
    const mod = await setup(item);
    await mod.updatePastEventAction(input());
    expect(mod.prisma.hangoutStop.create).toHaveBeenCalledWith({
      data: {
        hangoutId: HANGOUT_ID,
        position: 5,
        type: "LOCATION",
        title: "Cavendish Cinestarz Deluxe",
        durationMinutes: 60,
      },
    });
    expect(mod.prisma.hangoutStop.update).not.toHaveBeenCalled();
  });

  it("leaves the stops alone when the place is blank, and clears a blank description", async () => {
    const mod = await setup();
    await mod.updatePastEventAction(input({ place: "  ", description: "" }));
    expect(mod.prisma.hangoutStop.update).not.toHaveBeenCalled();
    expect(mod.prisma.hangoutStop.create).not.toHaveBeenCalled();
    expect(mod.prisma.hangout.update).toHaveBeenCalledWith({
      where: { id: HANGOUT_ID },
      data: { description: null },
    });
  });

  it("does not touch an unchanged place or people that are already right", async () => {
    const mod = await setup();
    mod.prisma.user.findMany.mockResolvedValue([
      { id: SAM, name: "Sam", email: "sam@x.test" },
      { id: BOB, name: "Bob", email: "bob@x.test" },
    ]);
    await mod.updatePastEventAction(
      input({ place: "Old cinema", memberIds: [SAM, BOB], guests: ["Denmar", "Robin", "denmar"] })
    );
    expect(mod.prisma.hangoutStop.update).not.toHaveBeenCalled();
    expect(mod.prisma.hangoutAttendee.updateMany).not.toHaveBeenCalled();
    expect(mod.prisma.hangoutGuest.deleteMany).not.toHaveBeenCalled();
    expect(mod.prisma.hangoutGuest.createMany).not.toHaveBeenCalled();
  });

  it("is for admins only", async () => {
    const mod = await setup();
    mod.getCurrentUser.mockResolvedValue(member);
    await expect(mod.updatePastEventAction(input())).resolves.toEqual({
      error: "Forbidden: Admin access required",
    });
    mod.getCurrentUser.mockResolvedValue(null);
    await expect(mod.updatePastEventAction(input())).resolves.toEqual({
      error: "Forbidden: Admin access required",
    });
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("only edits a finished event that has a hangout", async () => {
    const only = "Only a finished event with a hangout can be edited here.";
    for (const item of [null, finished({ status: "IN_PLAN" }), finished({ hangouts: [] })]) {
      const mod = await setup(item);
      await expect(mod.updatePastEventAction(input())).resolves.toEqual({ error: only });
      expect(mod.prisma.$transaction).not.toHaveBeenCalled();
    }
  });

  it("refuses a member that does not exist and checks the input", async () => {
    const mod = await setup();
    mod.prisma.user.findMany.mockResolvedValue([{ id: SAM, name: "Sam", email: "sam@x.test" }]);
    await expect(mod.updatePastEventAction(input())).resolves.toEqual({
      error: "One of those members no longer exists.",
    });
    await expect(mod.updatePastEventAction(input({ guests: ["  "] }))).resolves.toEqual({
      error: "A guest needs a name",
    });
    await expect(mod.updatePastEventAction(input({ itemId: "nope" }))).resolves.toMatchObject({
      error: expect.any(String),
    });
    await expect(mod.updatePastEventAction(input({ place: "x".repeat(121) }))).resolves.toEqual({
      error: "Keep the place under 120 characters",
    });
    expect(mod.prisma.$transaction).not.toHaveBeenCalled();
  });
});
