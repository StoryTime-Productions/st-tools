import { beforeEach, describe, expect, it, vi } from "vitest";

const HANGOUT_ID = "11111111-1111-4111-8111-111111111111";
const KEY = { hangoutId: HANGOUT_ID, userId: "u1" };

async function load() {
  const prisma = {
    hangout: { findUnique: vi.fn().mockResolvedValue({ status: "SCHEDULED" }) },
    hangoutAttendee: { upsert: vi.fn(), findFirst: vi.fn() },
    hangoutPassenger: { deleteMany: vi.fn(), findFirst: vi.fn() },
    hangoutRider: { findFirst: vi.fn() },
    hangoutTransit: { deleteMany: vi.fn(), findFirst: vi.fn() },
    hangoutCar: { deleteMany: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const hangoutEnded = vi.fn().mockResolvedValue(false);
  const hasEnded = vi.fn().mockResolvedValue(false);
  const recomputeRoutes = vi.fn();
  const resplitCosts = vi.fn();
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/hangouts", () => ({ hangoutEnded, hasEnded }));
  vi.doMock("@/lib/routes", () => ({ recomputeRoutes }));
  vi.doMock("@/lib/cost-shares", () => ({ resplitCosts }));
  const mod = await import("@/lib/attendance");
  return { ...mod, prisma, hangoutEnded, hasEnded, recomputeRoutes, resplitCosts };
}

describe("applyAttendance", () => {
  beforeEach(() => vi.resetModules());

  it("keeps a Going answer without touching rides or routes", async () => {
    const mod = await load();

    await expect(mod.applyAttendance(HANGOUT_ID, "u1", "GOING")).resolves.toBeNull();
    expect(mod.prisma.hangoutAttendee.upsert).toHaveBeenCalledWith({
      where: { hangoutId_userId: KEY },
      create: { ...KEY, status: "GOING" },
      update: { status: "GOING" },
    });
    expect(mod.prisma.hangoutPassenger.deleteMany).not.toHaveBeenCalled();
    expect(mod.prisma.hangoutTransit.deleteMany).not.toHaveBeenCalled();
    expect(mod.recomputeRoutes).not.toHaveBeenCalled();
    expect(mod.resplitCosts).toHaveBeenCalledWith(HANGOUT_ID);
  });

  it("drops rides, transit and car and reroutes when leaving Going", async () => {
    const mod = await load();

    await mod.applyAttendance(HANGOUT_ID, "u1", "MAYBE");

    expect(mod.prisma.hangoutPassenger.deleteMany).toHaveBeenCalledWith({
      where: { hangoutId: HANGOUT_ID, OR: [{ userId: "u1" }, { viaUserId: "u1" }] },
    });
    expect(mod.prisma.hangoutTransit.deleteMany).toHaveBeenCalledWith({ where: KEY });
    expect(mod.prisma.hangoutCar.deleteMany).toHaveBeenCalledWith({
      where: { hangoutId: HANGOUT_ID, driverId: "u1" },
    });
    expect(mod.recomputeRoutes).toHaveBeenCalledWith(HANGOUT_ID);
  });

  it("marks Going on a finished event only for someone whose travel is recorded", async () => {
    const mod = await load();
    mod.hasEnded.mockResolvedValue(true);

    await expect(mod.applyAttendance(HANGOUT_ID, "u1", "GOING")).resolves.toBe(mod.NO_TRAVEL);
    expect(mod.prisma.hangoutAttendee.upsert).not.toHaveBeenCalled();

    mod.prisma.hangoutTransit.findFirst.mockResolvedValueOnce({ id: "t1" });
    await expect(mod.applyAttendance(HANGOUT_ID, "u1", "GOING")).resolves.toBeNull();
  });

  it("refuses unscheduled and ended hangouts without writing", async () => {
    const mod = await load();

    mod.prisma.hangout.findUnique.mockResolvedValueOnce({ status: "COLLECTING" });
    await expect(mod.applyAttendance(HANGOUT_ID, "u1", "GOING")).resolves.toBe(mod.NOT_SCHEDULED);
    mod.hangoutEnded.mockResolvedValueOnce(true);
    await expect(mod.applyAttendance(HANGOUT_ID, "u1", "GOING")).resolves.toBe(mod.ENDED);
    expect(mod.prisma.hangoutAttendee.upsert).not.toHaveBeenCalled();
  });
});
