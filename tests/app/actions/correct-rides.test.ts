import { beforeEach, describe, expect, it, vi } from "vitest";
import { correctRideAction, type RideChange } from "@/app/actions/correct-rides";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  findUnique: vi.fn(),
  runAs: vi.fn((_user: unknown, _via: string, fn: () => unknown) => fn()),
  offerCarAction: vi.fn(),
  updateCarAction: vi.fn(),
  removeCarAction: vi.fn(),
  assignPassengerAction: vi.fn(),
  unassignPassengerAction: vi.fn(),
  recomputeRoutesAction: vi.fn(),
  setTransitAction: vi.fn(),
  clearTransitAction: vi.fn(),
  findGuest: vi.fn(),
  offerGuestCar: vi.fn(),
  assignGuest: vi.fn(),
  unassignGuest: vi.fn(),
  setGuestTransit: vi.fn(),
  clearGuestTransit: vi.fn(),
}));
vi.mock("@/lib/guest-rides", () => mocks);
vi.mock("@/lib/get-current-user", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique } } }));
vi.mock("@/lib/api-actor", () => ({ runAs: mocks.runAs }));
vi.mock("@/app/actions/carpools", () => mocks);
vi.mock("@/app/actions/hangout-transit", () => mocks);

const admin = { id: "a1", name: "Admin", email: "a@x.test", role: "ADMIN" };
const rider = { id: "u1", name: "Alex" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(admin);
  mocks.findUnique.mockResolvedValue(rider);
  mocks.findGuest.mockResolvedValue(null);
});

describe("correctRideAction", () => {
  it("writes a guest's rides for them instead of acting as a member", async () => {
    mocks.findGuest.mockResolvedValue({ id: "g1", name: "Plus One", drives: null });
    const point = { kind: "COMMON" as const, address: "1 Main St" };

    await correctRideAction("h1", { do: "offerCar", userId: "g1", seats: 3, address: "2 Elm St" });
    await correctRideAction("h1", {
      do: "assign",
      carId: "c1",
      userId: "g1",
      direction: "PICKUP",
      point,
    });
    await correctRideAction("h1", {
      do: "transit",
      userId: "g1",
      direction: "PICKUP",
      values: { start: "3 Oak St" },
    });

    expect(mocks.offerGuestCar).toHaveBeenCalledWith("a1", "h1", "g1", 3, "2 Elm St");
    expect(mocks.assignGuest).toHaveBeenCalledWith("a1", "c1", "g1", "PICKUP", point);
    expect(mocks.setGuestTransit).toHaveBeenCalledWith("a1", "h1", "g1", "PICKUP", {
      start: "3 Oak St",
    });
    expect(mocks.runAs.mock.calls.map(([user]) => user)).toEqual([admin, admin, admin]);

    const there = { userId: "g1", direction: "PICKUP" as const };
    await correctRideAction("h1", { do: "unassign", carId: "c1", ...there });
    await correctRideAction("h1", { do: "clearTransit", ...there });
    expect(mocks.unassignGuest).toHaveBeenCalledWith("a1", "c1", "g1", "PICKUP");
    expect(mocks.clearGuestTransit).toHaveBeenCalledWith("a1", "h1", "g1", "PICKUP");
  });

  it("is for admins only", async () => {
    mocks.getCurrentUser.mockResolvedValue({ ...admin, role: "MEMBER" });
    await expect(correctRideAction("h1", { do: "recompute" })).resolves.toEqual({
      error: "Forbidden: Admin access required",
    });
    expect(mocks.runAs).not.toHaveBeenCalled();
  });

  it("offers cars and chooses transit as that person, the rest as the admin", async () => {
    const point = { kind: "HOME" as const };
    const cases: [RideChange, typeof rider | typeof admin, () => unknown][] = [
      [{ do: "offerCar", userId: "u1", seats: 3 }, rider, () => mocks.offerCarAction],
      [
        { do: "transit", userId: "u1", direction: "PICKUP", values: {} },
        rider,
        () => mocks.setTransitAction,
      ],
      [
        { do: "clearTransit", userId: "u1", direction: "PICKUP" },
        rider,
        () => mocks.clearTransitAction,
      ],
      [
        { do: "updateCar", carId: "c1", values: { seats: 2, startAddress: null } },
        admin,
        () => mocks.updateCarAction,
      ],
      [{ do: "removeCar", carId: "c1" }, admin, () => mocks.removeCarAction],
      [
        { do: "assign", carId: "c1", userId: "u1", direction: "PICKUP", point },
        admin,
        () => mocks.assignPassengerAction,
      ],
      [
        { do: "unassign", carId: "c1", userId: "u1", direction: "PICKUP" },
        admin,
        () => mocks.unassignPassengerAction,
      ],
      [{ do: "recompute" }, admin, () => mocks.recomputeRoutesAction],
    ];
    for (const [change, actor, action] of cases) {
      mocks.runAs.mockClear();
      await correctRideAction("h1", change);
      expect(mocks.runAs).toHaveBeenCalledWith(actor, "edited by Admin", expect.any(Function));
      expect(action()).toHaveBeenCalledTimes(1);
    }
  });

  it("says so when the member is gone", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(
      correctRideAction("h1", { do: "offerCar", userId: "u9", seats: 1 })
    ).resolves.toEqual({ error: "That member no longer exists." });
  });
});
