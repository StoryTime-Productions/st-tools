import { PassengerPointKind, RideDirection, TransitMode } from "@prisma/client";
import { logHangoutEvent } from "@/lib/hangout-events";
import { revalidateHangoutPage } from "@/lib/hangout-live";
import { hasEnded } from "@/lib/hangouts";
import { prisma } from "@/lib/prisma";
import { recomputeRoutes, recomputeTransit } from "@/lib/routes";
import { geocodeAddress, locateAddress } from "@/lib/tomtom";

/**
 * Rides for people with no account, recorded by an admin. A guest has no saved home, so every place
 * is typed. Callers check that the caller is an admin.
 */
export type GuestRideResult = { error: string } | { success: true };

const NOT_FOUND = "That person isn't on this hangout";
const NO_PLACE = "Couldn't find that address";
const WORDS = {
  [RideDirection.PICKUP]: "getting there",
  [RideDirection.DROPOFF]: "getting home",
};

/** The guest with this id or name on the hangout, if there is one. */
export const findGuest = (hangoutId: string, ref: string) =>
  prisma.hangoutGuest.findFirst({
    where: {
      hangoutId,
      OR: [
        ...(/^[0-9a-f-]{36}$/i.test(ref) ? [{ id: ref }] : []),
        { name: { equals: ref.trim(), mode: "insensitive" as const } },
      ],
    },
    select: { id: true, name: true, drives: { select: { id: true } } },
  });

async function saved(hangoutId: string, actorId: string, summary: string) {
  await logHangoutEvent({ hangoutId, actorId, kind: "rides.assigned", summary });
  await recomputeRoutes(hangoutId, { past: await hasEnded(hangoutId) });
  revalidateHangoutPage(hangoutId);
  return { success: true } as const;
}

export async function offerGuestCar(
  actorId: string,
  hangoutId: string,
  guestId: string,
  seats: number,
  address?: string
): Promise<GuestRideResult> {
  const guest = await findGuest(hangoutId, guestId);
  if (!guest) return { error: NOT_FOUND };
  if (guest.drives) return { error: `${guest.name} already has a car` };
  if (!Number.isInteger(seats) || seats < 1 || seats > 12) return { error: "Seats: 1 to 12" };
  if (!address?.trim()) return { error: "Add where they set off from" };
  const place = await locateAddress(address.trim());
  if (!place || "error" in place) return { error: place?.error ?? NO_PLACE };

  await prisma.$transaction([
    prisma.hangoutPassenger.deleteMany({ where: { hangoutId, guestId: guest.id } }),
    prisma.hangoutTransit.deleteMany({ where: { hangoutId, guestId: guest.id } }),
    prisma.hangoutGuest.update({ where: { id: guest.id }, data: { carId: null } }),
    prisma.hangoutCar.create({
      data: {
        hangoutId,
        driverGuestId: guest.id,
        seats,
        startAddress: place.address,
        startLat: place.lat,
        startLon: place.lon,
      },
    }),
  ]);
  return saved(hangoutId, actorId, `{actor} added ${guest.name}'s car`);
}

export async function assignGuest(
  actorId: string,
  carId: string,
  guestId: string,
  direction: RideDirection,
  point: { kind: PassengerPointKind; address?: string; viaUserId?: string }
): Promise<GuestRideResult> {
  const car = await prisma.hangoutCar.findUnique({
    where: { id: carId },
    select: { hangoutId: true, seats: true, driverGuestId: true, passengers: true },
  });
  const guest = car && (await findGuest(car.hangoutId, guestId));
  if (!car || !guest) return { error: NOT_FOUND };
  if (guest.drives) return { error: `${guest.name} is driving their own car` };
  const others = car.passengers.filter((p) => p.direction === direction && p.guestId !== guest.id);
  if (others.length >= car.seats) return { error: "That car is full" };

  const values = {
    carId,
    pointKind: point.kind,
    viaUserId: null as string | null,
    commonLabel: null as string | null,
    commonLat: null as number | null,
    commonLon: null as number | null,
  };
  if (point.kind === PassengerPointKind.COMMON) {
    const place = await geocodeAddress(point.address?.trim() ?? "");
    if (!place || place === "no-match") return { error: NO_PLACE };
    Object.assign(values, {
      commonLabel: place.address,
      commonLat: place.lat,
      commonLon: place.lon,
    });
  } else if (point.kind === PassengerPointKind.RIDER_HOME) {
    const via = others.find((p) => p.userId === point.viaUserId);
    if (!via) return { error: "Pick someone else on this list" };
    values.viaUserId = via.userId;
  } else {
    return { error: `${guest.name} has no home address: pick a meeting point` };
  }

  await prisma.$transaction([
    prisma.hangoutTransit.deleteMany({
      where: { hangoutId: car.hangoutId, guestId: guest.id, direction },
    }),
    prisma.hangoutPassenger.upsert({
      where: { guestId_direction: { guestId: guest.id, direction } },
      create: { hangoutId: car.hangoutId, guestId: guest.id, direction, ...values },
      update: values,
    }),
  ]);
  return saved(
    car.hangoutId,
    actorId,
    `{actor} added ${guest.name} to a car (${WORDS[direction]})`
  );
}

export async function unassignGuest(
  actorId: string,
  carId: string,
  guestId: string,
  direction: RideDirection
): Promise<GuestRideResult> {
  const car = await prisma.hangoutCar.findUnique({
    where: { id: carId },
    select: { hangoutId: true },
  });
  if (!car) return { error: "That car is gone" };
  await prisma.hangoutPassenger.deleteMany({ where: { carId, guestId, direction } });
  return saved(car.hangoutId, actorId, `{actor} took a guest off a car (${WORDS[direction]})`);
}

export async function setGuestTransit(
  actorId: string,
  hangoutId: string,
  guestId: string,
  direction: RideDirection,
  values: {
    start?: string;
    startStopId?: string | null;
    destination?: string | null;
    mode?: TransitMode;
  }
): Promise<GuestRideResult> {
  const guest = await findGuest(hangoutId, guestId);
  if (!guest) return { error: NOT_FOUND };
  if (guest.drives) return { error: `${guest.name} is driving their own car` };

  const home = direction === RideDirection.DROPOFF;
  // getting home starts at one of the hangout's stops, the last unless another is picked
  const stop = home
    ? await prisma.hangoutStop.findFirst({
        where: {
          hangoutId,
          address: { not: null },
          ...(values.startStopId ? { id: values.startStopId } : {}),
        },
        orderBy: { position: "desc" },
        select: { address: true },
      })
    : null;
  const typed = home ? stop?.address : values.start?.trim();
  if (!typed) return { error: home ? "Pick a stop that has an address" : "Add an address" };
  const from = await geocodeAddress(typed);
  const to = home ? await geocodeAddress(values.destination?.trim() ?? "") : null;
  if (!from || from === "no-match" || (home && (!to || to === "no-match")))
    return { error: NO_PLACE };
  const end = to && to !== "no-match" ? to : null;

  const data = {
    mode: values.mode ?? TransitMode.TRANSIT,
    startAddress: from.address,
    startLat: from.lat,
    startLon: from.lon,
    destAddress: end?.address ?? null,
    destLat: end?.lat ?? null,
    destLon: end?.lon ?? null,
  };
  await prisma.$transaction([
    prisma.hangoutPassenger.deleteMany({ where: { hangoutId, guestId: guest.id, direction } }),
    prisma.hangoutGuest.update({ where: { id: guest.id }, data: { carId: null } }),
    prisma.hangoutTransit.upsert({
      where: { guestId_direction: { guestId: guest.id, direction } },
      create: { hangoutId, guestId: guest.id, direction, ...data },
      update: data,
    }),
  ]);
  const done = await saved(
    hangoutId,
    actorId,
    `{actor} recorded ${guest.name}'s trip (${WORDS[direction]})`
  );
  // routing the cars of a finished hangout leaves transit alone, so the new trip is planned here
  await recomputeTransit(hangoutId);
  revalidateHangoutPage(hangoutId);
  return done;
}

export async function clearGuestTransit(
  actorId: string,
  hangoutId: string,
  guestId: string,
  direction: RideDirection
): Promise<GuestRideResult> {
  await prisma.hangoutTransit.deleteMany({ where: { hangoutId, guestId, direction } });
  return saved(hangoutId, actorId, `{actor} removed a guest's trip (${WORDS[direction]})`);
}
