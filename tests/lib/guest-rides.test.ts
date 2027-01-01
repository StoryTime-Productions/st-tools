import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assignGuest,
  clearGuestTransit,
  offerGuestCar,
  setGuestTransit,
  unassignGuest,
} from "@/lib/guest-rides";

const mocks = vi.hoisted(() => {
  const model = () => ({
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
  });
  return {
    prisma: {
      hangoutGuest: model(),
      hangoutCar: model(),
      hangoutPassenger: model(),
      hangoutTransit: model(),
      hangoutStop: model(),
      $transaction: vi.fn(),
    },
    geocodeAddress: vi.fn(),
    locateAddress: vi.fn(),
    recomputeRoutes: vi.fn(),
    recomputeTransit: vi.fn(),
    logHangoutEvent: vi.fn(),
    revalidateHangoutPage: vi.fn(),
    hasEnded: vi.fn(),
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/tomtom", () => mocks);
vi.mock("@/lib/routes", () => mocks);
vi.mock("@/lib/hangout-events", () => mocks);
vi.mock("@/lib/hangout-live", () => mocks);
vi.mock("@/lib/hangouts", () => mocks);

const guest = { id: "g1", name: "Plus One", drives: null };
const place = { address: "1 Main St", lat: 1, lon: 2 };
const { prisma } = mocks;

beforeEach(() => {
  vi.clearAllMocks();
  prisma.hangoutGuest.findFirst.mockResolvedValue(guest);
  prisma.hangoutCar.findUnique.mockResolvedValue({
    hangoutId: "h1",
    seats: 1,
    driverGuestId: null,
    passengers: [],
  });
  prisma.hangoutStop.findFirst.mockResolvedValue({ address: "9 Party Rd" });
  mocks.geocodeAddress.mockResolvedValue(place);
  mocks.locateAddress.mockResolvedValue(place);
  mocks.hasEnded.mockResolvedValue(true);
});

describe("guest rides", () => {
  it("gives a guest a car from a typed start, and routes a finished hangout", async () => {
    await expect(offerGuestCar("a1", "h1", "g1", 3, "1 Main St")).resolves.toEqual({
      success: true,
    });

    expect(prisma.hangoutCar.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ driverGuestId: "g1", seats: 3, startAddress: "1 Main St" }),
    });
    expect(mocks.recomputeRoutes).toHaveBeenCalledWith("h1", { past: true });
  });

  it("refuses a car with no start, and one for someone not on the hangout", async () => {
    await expect(offerGuestCar("a1", "h1", "g1", 3)).resolves.toEqual({
      error: "Add where they set off from",
    });
    prisma.hangoutGuest.findFirst.mockResolvedValue(null);
    await expect(offerGuestCar("a1", "h1", "g9", 3, "1 Main St")).resolves.toHaveProperty("error");
    expect(prisma.hangoutCar.create).not.toHaveBeenCalled();
  });

  it("seats a guest at a meeting point, never at a home they don't have", async () => {
    await expect(assignGuest("a1", "c1", "g1", "PICKUP", { kind: "HOME" })).resolves.toEqual({
      error: "Plus One has no home address: pick a meeting point",
    });
    await expect(
      assignGuest("a1", "c1", "g1", "PICKUP", { kind: "COMMON", address: "1 Main St" })
    ).resolves.toEqual({ success: true });
    expect(prisma.hangoutPassenger.upsert).toHaveBeenCalledTimes(1);
  });

  it("refuses a full car", async () => {
    prisma.hangoutCar.findUnique.mockResolvedValue({
      hangoutId: "h1",
      seats: 1,
      passengers: [{ direction: "PICKUP", userId: "u1", guestId: null }],
    });

    await expect(
      assignGuest("a1", "c1", "g1", "PICKUP", { kind: "COMMON", address: "1 Main St" })
    ).resolves.toEqual({ error: "That car is full" });
  });

  it("takes a guest's trip home from the hangout's stop to where they typed", async () => {
    await expect(
      setGuestTransit("a1", "h1", "g1", "DROPOFF", { destination: "1 Main St" })
    ).resolves.toEqual({ success: true });

    expect(mocks.geocodeAddress).toHaveBeenCalledWith("9 Party Rd");
    expect(prisma.hangoutTransit.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.recomputeTransit).toHaveBeenCalledWith("h1");
  });

  it("says so when an address can't be found", async () => {
    mocks.geocodeAddress.mockResolvedValue("no-match");

    await expect(
      setGuestTransit("a1", "h1", "g1", "PICKUP", { start: "nowhere" })
    ).resolves.toEqual({ error: "Couldn't find that address" });
    expect(prisma.hangoutTransit.upsert).not.toHaveBeenCalled();
  });

  it("removes a guest from a car or from transit", async () => {
    await unassignGuest("a1", "c1", "g1", "PICKUP");
    await clearGuestTransit("a1", "h1", "g1", "PICKUP");

    expect(prisma.hangoutPassenger.deleteMany).toHaveBeenCalled();
    expect(prisma.hangoutTransit.deleteMany).toHaveBeenCalled();
  });

  it("refuses a second car, bad seats, and a driver riding or taking transit", async () => {
    await expect(offerGuestCar("a1", "h1", "g1", 0, "1 Main St")).resolves.toEqual({
      error: "Seats: 1 to 12",
    });
    mocks.locateAddress.mockResolvedValueOnce({ error: "Not a real place" });
    await expect(offerGuestCar("a1", "h1", "g1", 2, "x")).resolves.toEqual({
      error: "Not a real place",
    });
    prisma.hangoutGuest.findFirst.mockResolvedValue({ ...guest, drives: { id: "c9" } });
    const point = { kind: "COMMON" as const, address: "1 Main St" };
    await expect(offerGuestCar("a1", "h1", "g1", 2, "1 Main St")).resolves.toHaveProperty("error");
    await expect(assignGuest("a1", "c1", "g1", "PICKUP", point)).resolves.toHaveProperty("error");
    await expect(setGuestTransit("a1", "h1", "g1", "PICKUP", {})).resolves.toHaveProperty("error");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("meets at a member rider's home, if they are on that list", async () => {
    const via = { kind: "RIDER_HOME" as const, viaUserId: "u1" };
    await expect(assignGuest("a1", "c1", "g1", "PICKUP", via)).resolves.toEqual({
      error: "Pick someone else on this list",
    });
    prisma.hangoutCar.findUnique.mockResolvedValue({
      hangoutId: "h1",
      seats: 2,
      passengers: [{ direction: "PICKUP", userId: "u1", guestId: null }],
    });
    await expect(assignGuest("a1", "c1", "g1", "PICKUP", via)).resolves.toEqual({
      success: true,
    });
  });

  it("needs a meeting point that resolves, a car that exists, and a start", async () => {
    mocks.geocodeAddress.mockResolvedValueOnce(null);
    await expect(assignGuest("a1", "c1", "g1", "PICKUP", { kind: "COMMON" })).resolves.toEqual({
      error: "Couldn't find that address",
    });
    prisma.hangoutCar.findUnique.mockResolvedValue(null);
    await expect(
      assignGuest("a1", "c1", "g1", "PICKUP", { kind: "COMMON" })
    ).resolves.toHaveProperty("error");
    await expect(unassignGuest("a1", "c1", "g1", "PICKUP")).resolves.toEqual({
      error: "That car is gone",
    });
    await expect(setGuestTransit("a1", "h1", "g1", "PICKUP", {})).resolves.toEqual({
      error: "Add an address",
    });
    prisma.hangoutStop.findFirst.mockResolvedValue(null);
    await expect(
      setGuestTransit("a1", "h1", "g1", "DROPOFF", { startStopId: "s1" })
    ).resolves.toEqual({ error: "Pick a stop that has an address" });
    prisma.hangoutGuest.findFirst.mockResolvedValue(null);
    await expect(setGuestTransit("a1", "h1", "g9", "PICKUP", {})).resolves.toHaveProperty("error");
  });
});
