import { beforeEach, describe, expect, it, vi } from "vitest";

// What an API token may do that the app itself may not: change any event, finished ones included.

const HID = "5f0c1c7e-3b1d-4d2e-9a53-1d3f6a7b8c9d";
const CID = "6a0c1c7e-3b1d-4d2e-9a53-1d3f6a7b8c9d";
const GID = "7a0c1c7e-3b1d-4d2e-9a53-1d3f6a7b8c9d";
const owner = { id: "u-admin", name: "Alex Admin", role: "ADMIN" };
const PAST = "2026-01-10T19:00";

async function load() {
  vi.resetModules();
  const prisma = {
    user: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ id: "u-admin", name: "Alex Admin", email: "n@x.test" }]),
      findUnique: vi.fn().mockResolvedValue(owner),
    },
    hangout: {
      findUnique: vi.fn().mockResolvedValue({
        status: "SCHEDULED",
        startSlot: PAST,
        stops: [{ durationMinutes: 60, arriveBy: null }],
        bucketItemId: "item1",
        bucketItem: { status: "DONE" },
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    bucketItem: { update: vi.fn().mockResolvedValue({}) },
    hangoutGuest: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ id: GID, name: "Guest One", hangoutId: HID, drives: null }),
      create: vi.fn().mockResolvedValue({ id: GID }),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    hangoutCar: {
      findFirst: vi.fn().mockResolvedValue({ id: CID }),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: CID }),
      update: vi.fn().mockResolvedValue({}),
    },
    hangoutStop: { findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
    hangoutPendingUpdate: { create: vi.fn().mockResolvedValue({}) },
    $transaction: vi.fn(async (calls: Promise<unknown>[]) => Promise.all(calls)),
  };
  const locateAddress = vi.fn().mockResolvedValue({ address: "1 Main St", lat: 1, lon: 2 });
  const recomputeRoutes = vi.fn();
  const logHangoutEvent = vi.fn();
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/tomtom", () => ({ locateAddress }));
  vi.doMock("@/lib/hangout-events", () => ({ logHangoutEvent, logBotPost: vi.fn() }));
  const routes = await vi.importActual<typeof import("@/lib/routes")>("@/lib/routes");
  vi.doMock("@/lib/routes", () => ({ ...routes, recomputeRoutes }));
  const ops = await import("@/lib/admin-ops");
  const ctx = ops.makeCtx({
    tokenId: "t1",
    tokenName: "Claude",
    userId: "u-admin",
    user: owner as never,
  });
  return {
    prisma,
    locateAddress,
    recomputeRoutes,
    logHangoutEvent,
    routes,
    run: (name: string, args: unknown) => ops.runOp(name, args, ctx),
    ...(await import("@/lib/api-actor")),
    ...(await import("@/lib/hangouts")),
    ...(await import("@/lib/hangout-updates")),
  };
}

describe("finished events", () => {
  beforeEach(() => vi.unstubAllEnvs());

  it("are closed in the app and open to a token", async () => {
    const mod = await load();
    await expect(mod.hangoutEnded(HID)).resolves.toBe(true);
    await expect(mod.runAs(owner as never, "token", () => mod.hangoutEnded(HID))).resolves.toBe(
      false
    );
  });

  it("queue nothing for Discord when a token edits them", async () => {
    const mod = await load();
    await mod.runAs(owner as never, "token", () => mod.queueUpdate(HID, "Carpools", "a", "b"));
    expect(mod.prisma.hangoutPendingUpdate.create).not.toHaveBeenCalled();

    await mod.queueUpdate(HID, "Carpools", "a", "b");
    expect(mod.prisma.hangoutPendingUpdate.create).toHaveBeenCalledOnce();
  });
});

describe("filling in missing map positions", () => {
  it("places stops and car starts, and names what it could not", async () => {
    const mod = await load();
    mod.prisma.hangoutStop.findMany.mockResolvedValue([{ id: "s1", address: "1 Main St" }]);
    mod.prisma.hangoutCar.findMany.mockResolvedValue([{ id: CID, startAddress: "nowhere" }]);
    mod.locateAddress.mockImplementation(async (address: string) =>
      address === "nowhere" ? { error: "no" } : { address, lat: 1, lon: 2 }
    );

    await expect(mod.routes.locateMissing(HID)).resolves.toEqual(["nowhere"]);
    expect(mod.prisma.hangoutStop.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { lat: 1, lon: 2 },
    });
    expect(mod.prisma.hangoutCar.update).not.toHaveBeenCalled();
  });

  it("writes a car's start once it is found", async () => {
    const mod = await load();
    mod.prisma.hangoutCar.findMany.mockResolvedValue([{ id: CID, startAddress: "1 Main St" }]);

    await expect(mod.routes.locateMissing(HID)).resolves.toEqual([]);
    expect(mod.prisma.hangoutCar.update).toHaveBeenCalledWith({
      where: { id: CID },
      data: { startLat: 1, startLon: 2 },
    });
  });
});

describe("date and guest operations", () => {
  it("moves a past event and its Done card to a new date", async () => {
    const mod = await load();

    await mod.run("hangout.time", { hangoutId: HID, slot: "2026-07-04T18:00" });

    expect(mod.prisma.hangout.update).toHaveBeenCalledWith({
      where: { id: HID },
      data: { startSlot: "2026-07-04T18:00" },
    });
    expect(mod.prisma.bucketItem.update).toHaveBeenCalledWith({
      where: { id: "item1" },
      data: expect.objectContaining({ seasonYear: 2026 }),
    });
    expect(mod.recomputeRoutes).toHaveBeenCalledWith(HID);
  });

  it("will not move an unlocked or unknown hangout", async () => {
    const mod = await load();
    mod.prisma.hangout.findUnique.mockResolvedValueOnce({ status: "COLLECTING" });
    await expect(mod.run("hangout.time", { hangoutId: HID, slot: PAST })).rejects.toThrow("Lock");
    mod.prisma.hangout.findUnique.mockResolvedValueOnce(null);
    await expect(mod.run("hangout.time", { hangoutId: HID, slot: PAST })).rejects.toThrow(
      "not found"
    );
  });

  it("adds, edits and removes a guest", async () => {
    const mod = await load();

    await mod.run("guest.add", {
      hangoutId: HID,
      name: "Guest One",
      carId: CID,
      plusOneOf: "Alex Admin",
    });
    expect(mod.prisma.hangoutGuest.create.mock.calls[0][0].data).toMatchObject({
      name: "Guest One",
      carId: CID,
      plusOneOfId: "u-admin",
    });

    await mod.run("guest.update", { guestId: GID, carId: null, note: "Walked" });
    expect(mod.prisma.hangoutGuest.update.mock.calls[0][0].data).toMatchObject({
      carId: null,
      commute: "Walked",
    });

    await mod.run("guest.remove", { guestId: GID });
    expect(mod.prisma.hangoutGuest.delete).toHaveBeenCalledWith({ where: { id: GID } });
    expect(mod.logHangoutEvent).toHaveBeenCalledTimes(3);
  });

  it("404s an unknown guest and a car from another hangout", async () => {
    const mod = await load();
    mod.prisma.hangoutCar.findFirst.mockResolvedValueOnce(null);
    await expect(
      mod.run("guest.add", { hangoutId: HID, name: "Guest One", carId: CID })
    ).rejects.toThrow("isn't on this hangout");
    mod.prisma.hangoutGuest.findUnique.mockResolvedValueOnce(null);
    await expect(mod.run("guest.remove", { guestId: GID })).rejects.toThrow("Guest not found");
  });

  it("gives a guest a car, once, from a place on the map", async () => {
    const mod = await load();
    const args = { guestId: GID, seats: 4, startAddress: "1 Main St" };

    await expect(mod.run("car.offerGuest", args)).resolves.toEqual({ carId: CID });
    expect(mod.prisma.hangoutCar.create.mock.calls[0][0].data).toMatchObject({
      driverGuestId: GID,
      startLat: 1,
      startLon: 2,
    });

    mod.locateAddress.mockResolvedValueOnce({ error: "Couldn't find that address." });
    await expect(mod.run("car.offerGuest", args)).rejects.toThrow("Couldn't find");

    mod.prisma.hangoutGuest.findUnique.mockResolvedValueOnce({
      id: GID,
      name: "Guest One",
      hangoutId: HID,
      drives: { id: CID },
    });
    await expect(mod.run("car.offerGuest", args)).rejects.toThrow("already have a car");
  });
});
