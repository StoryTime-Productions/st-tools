import { beforeEach, describe, expect, it, vi } from "vitest";

const HID = "5f0c1c7e-3b1d-4d2e-9a53-1d3f6a7b8c9d";
const CID = "6a0c1c7e-3b1d-4d2e-9a53-1d3f6a7b8c9d";
const admin = { id: "u-admin", name: "Alex Admin", role: "ADMIN" };
const sam = { id: "u-member", name: "Sam Member", email: "s@x.test", role: "MEMBER" };
const members = [
  { id: "u-admin", name: "Alex Admin", email: "n@x.test", discordId: null },
  { id: "u-member", name: "Sam Member", email: "s@x.test", discordId: null },
  { id: "u-sam1", name: "Jo Park", email: "a@x.test", discordId: null },
  { id: "u-sam2", name: "Jo Park", email: "b@x.test", discordId: null },
];

const ACTIONS = {
  "@/app/actions/hangouts": [
    "addStopAction",
    "cancelHangoutAction",
    "createHangoutAction",
    "deleteStopAction",
    "lockInHangoutAction",
    "moveStopAction",
    "reopenAvailabilityAction",
    "saveAvailabilityAction",
    "setAttendanceAction",
    "setAvailabilitySetupAction",
    "updateHangoutAction",
    "updatePastEventAction",
    "updateStopAction",
  ],
  "@/app/actions/carpools": [
    "assignPassengerAction",
    "offerCarAction",
    "recomputeRoutesAction",
    "removeCarAction",
    "unassignPassengerAction",
    "updateCarAction",
  ],
  "@/app/actions/costs": ["addCostAction", "deleteCostAction", "updateCostAction"],
  "@/app/actions/payments": [
    "confirmPaymentAction",
    "markRefundedAction",
    "markSentAction",
    "revertConfirmationAction",
    "undoSentAction",
  ],
  "@/app/actions/hangout-transit": ["clearTransitAction", "setTransitAction"],
} as const;

async function load() {
  vi.resetModules();
  const { actingAs } = await import("@/lib/api-actor");
  /** Every action records who it ran as, which is the point of the seam. */
  const ranAs: Record<string, string | undefined> = {};
  const actions: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const [path, names] of Object.entries(ACTIONS)) {
    const exports: Record<string, unknown> = {};
    for (const name of names) {
      actions[name] = vi.fn(async () => {
        ranAs[name] = actingAs()?.user.id;
        return { success: true };
      });
      exports[name] = actions[name];
    }
    vi.doMock(path, () => exports);
  }
  const prisma = {
    user: {
      findMany: vi.fn().mockResolvedValue(members),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === "u-member" ? sam : null
      ),
      update: vi.fn().mockResolvedValue({}),
    },
    hangout: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
    hangoutCar: { findUnique: vi.fn().mockResolvedValue(null) },
    hangoutCost: { findUnique: vi.fn().mockResolvedValue({ collectorId: "u-member" }) },
    bucketItem: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const locateAddress = vi.fn().mockResolvedValue({ address: "1 Main St", lat: 1, lon: 2 });
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/tomtom", () => ({ locateAddress }));
  // nobody here is a guest; guest rides have their own tests
  const guestRides = {
    findGuest: vi.fn().mockResolvedValue(null),
    offerGuestCar: vi.fn().mockResolvedValue({ success: true }),
    assignGuest: vi.fn().mockResolvedValue({ success: true }),
    unassignGuest: vi.fn().mockResolvedValue({ success: true }),
    setGuestTransit: vi.fn().mockResolvedValue({ success: true }),
    clearGuestTransit: vi.fn().mockResolvedValue({ success: true }),
  };
  vi.doMock("@/lib/guest-rides", () => guestRides);
  const mod = await import("@/lib/admin-ops");
  const ctx = mod.makeCtx({
    tokenId: "t1",
    tokenName: "Claude",
    userId: "u-admin",
    user: admin as never,
  });
  const run = (name: string, args: unknown) => mod.runOp(name, args, ctx);
  return { ...mod, actions, ranAs, prisma, locateAddress, guestRides, run };
}

describe("admin operations", () => {
  beforeEach(() => vi.unstubAllEnvs());

  it("lists every operation with a summary and a JSON input shape", async () => {
    const mod = await load();

    const catalog = mod.catalog();

    expect(catalog.length).toBe(Object.keys(mod.OPS).length);
    for (const entry of catalog) {
      expect(entry.summary.length).toBeGreaterThan(10);
      expect(entry.input).toMatchObject({ type: "object" });
    }
    expect(catalog.map((entry) => entry.op)).toEqual(
      expect.arrayContaining(["attendance.set", "availability.set", "hangout.lock", "cost.add"])
    );
  });

  it("404s an unknown op, 422s bad arguments with where they went wrong", async () => {
    const mod = await load();

    await expect(mod.run("hangout.delete-everything", {})).rejects.toMatchObject({ status: 404 });
    await expect(mod.run("toString", {})).rejects.toMatchObject({ status: 404 });
    const bad = (await mod
      .run("attendance.set", { hangoutId: "nope", person: "x", status: "YES" })
      .catch((e: unknown) => e)) as { problems: { path: string }[] };
    expect(bad).toMatchObject({ status: 422, message: "Invalid arguments" });
    expect(bad.problems.map((p: { path: string }) => p.path)).toEqual(
      expect.arrayContaining(["hangoutId", "status"])
    );
    await expect(
      mod.run("attendance.set", { hangoutId: HID, person: "x", status: "GOING", extra: 1 })
    ).rejects.toMatchObject({ status: 422 });
  });

  it("runs member-level actions as that member, so the app's own rules apply to them", async () => {
    const mod = await load();

    await mod.run("attendance.set", {
      hangoutId: HID,
      person: "sam member",
      status: "NOT_GOING",
    });
    await mod.run("availability.set", {
      hangoutId: HID,
      person: "s@x.test",
      slots: ["2026-12-27T14:00"],
    });
    await mod.run("car.offer", { hangoutId: HID, person: "Sam Member", seats: 3 });
    await mod.run("transit.set", {
      hangoutId: HID,
      person: "Sam Member",
      direction: "PICKUP",
      start: "5 Elm St",
    });
    await mod.run("transit.clear", { hangoutId: HID, person: "Sam Member", direction: "PICKUP" });
    await mod.run("payment.sent", { costId: CID, person: "Sam Member", method: "CASH" });
    await mod.run("payment.undoSent", { costId: CID, person: "Sam Member" });

    expect(mod.actions.setAttendanceAction).toHaveBeenCalledWith({
      hangoutId: HID,
      status: "NOT_GOING",
    });
    expect(mod.actions.saveAvailabilityAction).toHaveBeenCalledWith({
      hangoutId: HID,
      slots: ["2026-12-27T14:00"],
    });
    expect(mod.actions.offerCarAction).toHaveBeenCalledWith(HID, 3, undefined);
    expect(mod.actions.setTransitAction).toHaveBeenCalledWith(HID, "PICKUP", { start: "5 Elm St" });
    expect(mod.actions.markSentAction).toHaveBeenCalledWith(CID, "CASH");
    for (const name of [
      "setAttendanceAction",
      "saveAvailabilityAction",
      "offerCarAction",
      "setTransitAction",
      "clearTransitAction",
      "markSentAction",
      "undoSentAction",
    ]) {
      expect(mod.ranAs[name]).toBe("u-member");
    }
  });

  it("runs the rest as the admin", async () => {
    const mod = await load();

    await mod.run("hangout.lock", { hangoutId: HID, slot: "2026-12-27T14:00" });
    await mod.run("hangout.reopen", { hangoutId: HID });
    await mod.run("hangout.cancel", { hangoutId: HID });
    await mod.run("stop.add", {
      hangoutId: HID,
      stop: { type: "LOCATION", title: "Pins", durationMinutes: 90 },
    });
    await mod.run("stop.move", { stopId: CID, direction: -1 });
    await mod.run("car.update", { carId: CID, seats: 5, startAddress: null });
    await mod.run("car.remove", { carId: CID });
    await mod.run("routes.recompute", { hangoutId: HID });

    expect(mod.actions.lockInHangoutAction).toHaveBeenCalledWith({
      hangoutId: HID,
      slot: "2026-12-27T14:00",
    });
    expect(mod.actions.addStopAction).toHaveBeenCalledWith(HID, {
      type: "LOCATION",
      title: "Pins",
      durationMinutes: 90,
      address: null,
      arriveBy: null,
      notes: null,
      bring: null,
      cashCents: null,
    });
    for (const name of [
      "lockInHangoutAction",
      "reopenAvailabilityAction",
      "cancelHangoutAction",
      "addStopAction",
      "moveStopAction",
      "updateCarAction",
      "removeCarAction",
      "recomputeRoutesAction",
    ]) {
      expect(mod.ranAs[name]).toBe("u-admin");
    }
  });

  it("never guesses a person: unknown and ambiguous names are a 422 with candidates", async () => {
    const mod = await load();

    await expect(
      mod.run("attendance.set", { hangoutId: HID, person: "Sam", status: "GOING" })
    ).rejects.toMatchObject({
      status: 422,
      problems: [{ path: "person", candidates: ["Sam Member"] }],
    });
    await expect(
      mod.run("attendance.set", { hangoutId: HID, person: "Jo Park", status: "GOING" })
    ).rejects.toMatchObject({ message: 'More than one member matches "Jo Park"' });
    expect(mod.actions.setAttendanceAction).not.toHaveBeenCalled();
  });

  it("a refused action is a 422 with the app's own message", async () => {
    const mod = await load();
    mod.actions.setAttendanceAction.mockResolvedValue({ error: "This hangout has already ended" });

    await expect(
      mod.run("attendance.set", { hangoutId: HID, person: "Sam Member", status: "GOING" })
    ).rejects.toMatchObject({ status: 422, message: "This hangout has already ended" });
  });

  it("asks for a human's confirmation before dropping people's saved availability", async () => {
    const mod = await load();
    mod.actions.setAvailabilitySetupAction.mockResolvedValue({ confirmDrop: 3 });
    const args = {
      hangoutId: HID,
      dates: ["2026-12-27"],
      startHour: 9,
      endHour: 17,
      deadline: null,
    };

    await expect(mod.run("availability.setup", args)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("3 people"),
    });
    expect(mod.actions.setAvailabilitySetupAction).toHaveBeenLastCalledWith({ ...args }, false);

    mod.actions.setAvailabilitySetupAction.mockResolvedValue({ success: true });
    await mod.run("availability.setup", { ...args, confirmDrop: true });
    expect(mod.actions.setAvailabilitySetupAction).toHaveBeenLastCalledWith({ ...args }, true);
  });

  it("resolves the people inside costs and rides", async () => {
    const mod = await load();

    await mod.run("cost.add", {
      hangoutId: HID,
      title: "Lanes",
      amountCents: 6000,
      collector: "Alex Admin",
      participants: ["Alex Admin", "Sam Member"],
    });
    await mod.run("ride.assign", {
      carId: CID,
      person: "Sam Member",
      direction: "DROPOFF",
      point: { kind: "RIDER_HOME", via: "Alex Admin" },
    });
    await mod.run("ride.assign", {
      carId: CID,
      person: "Sam Member",
      direction: "PICKUP",
      point: { kind: "COMMON", address: "Metro Cote-Vertu" },
    });
    await mod.run("ride.unassign", { carId: CID, person: "Sam Member", direction: "PICKUP" });

    expect(mod.actions.addCostAction).toHaveBeenCalledWith(HID, {
      title: "Lanes",
      amountCents: 6000,
      notes: null,
      collectorId: "u-admin",
      participantIds: ["u-admin", "u-member"],
    });
    expect(mod.actions.assignPassengerAction).toHaveBeenNthCalledWith(
      1,
      CID,
      "u-member",
      "DROPOFF",
      {
        kind: "RIDER_HOME",
        viaUserId: "u-admin",
      }
    );
    expect(mod.actions.assignPassengerAction).toHaveBeenNthCalledWith(
      2,
      CID,
      "u-member",
      "PICKUP",
      {
        kind: "COMMON",
        address: "Metro Cote-Vertu",
      }
    );
    expect(mod.actions.unassignPassengerAction).toHaveBeenCalledWith(CID, "u-member", "PICKUP");
  });

  it("confirms, reverts and refunds payments as the cost's collector", async () => {
    const mod = await load();

    await mod.run("payment.confirm", { costId: CID, person: "Alex Admin" });
    await mod.run("payment.revert", { costId: CID, person: "Alex Admin" });
    await mod.run("payment.refund", { costId: CID, person: "Alex Admin" });

    expect(mod.actions.confirmPaymentAction).toHaveBeenCalledWith(CID, "u-admin");
    for (const name of ["confirmPaymentAction", "revertConfirmationAction", "markRefundedAction"]) {
      expect(mod.ranAs[name]).toBe("u-member");
    }

    mod.prisma.hangoutCost.findUnique.mockResolvedValue(null);
    await expect(
      mod.run("payment.confirm", { costId: CID, person: "Alex Admin" })
    ).rejects.toMatchObject({ status: 404 });
  });

  it("sets a home address through the map lookup, and says when it cannot find it", async () => {
    const mod = await load();

    expect(await mod.run("person.setHome", { person: "Sam Member", address: "1 main" })).toEqual({
      homeAddress: "1 Main St",
    });
    expect(mod.prisma.user.update).toHaveBeenCalledWith({
      where: { id: "u-member" },
      data: { homeAddress: "1 Main St", homeLat: 1, homeLon: 2 },
    });

    mod.locateAddress.mockResolvedValue({ error: "Not in range" });
    await expect(
      mod.run("person.setHome", { person: "Sam Member", address: "x" })
    ).rejects.toMatchObject({ message: "Not in range" });
    mod.locateAddress.mockResolvedValue(null);
    await expect(
      mod.run("person.setHome", { person: "Sam Member", address: "x" })
    ).rejects.toMatchObject({ message: "Couldn't find that address" });
  });

  it("passes the actor's member row through, and refuses a member that vanished", async () => {
    const mod = await load();
    const ctx = mod.makeCtx({
      tokenId: "t",
      tokenName: "Claude",
      userId: "u-admin",
      user: admin as never,
    });

    await expect(ctx.as("u-gone", async () => 1)).rejects.toMatchObject({ status: 404 });
  });

  it("reads: people, items, hangouts and one whole hangout", async () => {
    const mod = await load();
    mod.prisma.hangout.findUnique.mockResolvedValue({
      id: HID,
      title: "Bowling",
      stopRoute: { x: 1 },
      stops: [],
    });

    await mod.run("people.list", {});
    await mod.run("items.list", { status: "TODO" });
    await mod.run("hangouts.list", {});
    const got = await mod.run("hangout.get", { hangoutId: HID });

    expect(got).toEqual({ id: HID, title: "Bowling", stops: [] });
    expect(mod.prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: expect.objectContaining({ homeAddress: true }) })
    );
    expect(mod.prisma.bucketItem.findMany.mock.calls[0][0].where).toEqual({ status: "TODO" });

    mod.prisma.hangout.findUnique.mockResolvedValue(null);
    await expect(mod.run("hangout.get", { hangoutId: HID })).rejects.toMatchObject({ status: 404 });
  });

  it("fixes up a finished event, resolving the members it names", async () => {
    const mod = await load();
    mod.actions.updatePastEventAction.mockResolvedValue({ success: true });

    await mod.run("event.update", {
      hangoutId: HID,
      startTime: "21:25",
      minutes: 155,
      members: [{ person: "Sam Member", note: "Drove" }, { person: "Alex Admin" }],
      guests: [{ name: "Taylor", note: "Walked" }],
    });
    expect(mod.actions.updatePastEventAction).toHaveBeenCalledWith({
      hangoutId: HID,
      startTime: "21:25",
      minutes: 155,
      members: [
        { userId: "u-member", note: "Drove" },
        { userId: "u-admin", note: undefined },
      ],
      guests: [{ name: "Taylor", note: "Walked" }],
    });

    // an absent list is left alone, not sent as empty
    await mod.run("event.update", { hangoutId: HID, place: "Cinema" });
    expect(mod.actions.updatePastEventAction).toHaveBeenLastCalledWith({
      hangoutId: HID,
      place: "Cinema",
      members: undefined,
    });
  });

  it("creates and updates a hangout as the admin, with nulls for blanks", async () => {
    const mod = await load();
    mod.actions.createHangoutAction.mockResolvedValue({ success: true, hangoutId: HID });

    expect(await mod.run("hangout.create", { bucketItemId: CID, title: "Bowling" })).toEqual({
      hangoutId: HID,
    });
    await mod.run("hangout.update", { hangoutId: HID, title: "Bowling 2", description: "x" });

    expect(mod.actions.createHangoutAction).toHaveBeenCalledWith({
      bucketItemId: CID,
      title: "Bowling",
      description: null,
    });
    expect(mod.actions.updateHangoutAction).toHaveBeenCalledWith({
      hangoutId: HID,
      title: "Bowling 2",
      description: "x",
    });
  });

  it("writes a guest's rides when the person named is a guest", async () => {
    const mod = await load();
    mod.guestRides.findGuest.mockResolvedValue({ id: "g1", name: "Plus One", drives: null });
    mod.prisma.hangoutCar.findUnique.mockResolvedValue({ hangoutId: HID });
    const who = { person: "Plus One" };
    const there = { direction: "PICKUP" };

    await mod.run("car.offer", { hangoutId: HID, ...who, seats: 2, homeAddress: "1 Main St" });
    await mod.run("ride.assign", {
      carId: CID,
      ...who,
      ...there,
      point: { kind: "COMMON", address: "1 Main St" },
    });
    await mod.run("ride.unassign", { carId: CID, ...who, ...there });
    await mod.run("transit.set", { hangoutId: HID, ...who, ...there, start: "1 Main St" });
    await mod.run("transit.clear", { hangoutId: HID, ...who, ...there });

    for (const fn of Object.values(mod.guestRides)) expect(fn).toHaveBeenCalled();
  });

  it("reports how long each trip takes, not its path", async () => {
    const mod = await load();
    mod.prisma.hangout.findUnique.mockResolvedValue({
      id: HID,
      transit: [
        { direction: "PICKUP", route: { minutes: 20, legs: [] } },
        { direction: "DROPOFF", route: { error: "No service" } },
        { direction: "PICKUP", route: null },
      ],
    });

    await expect(mod.run("hangout.get", { hangoutId: HID })).resolves.toMatchObject({
      transit: [
        { minutes: 20, routeError: null },
        { minutes: null, routeError: "No service" },
        { minutes: null, routeError: null },
      ],
    });
  });
});
