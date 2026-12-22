"use server";

import { z } from "zod";
import { RideDirection, TransitMode } from "@prisma/client";
import { logHangoutEvent } from "@/lib/hangout-events";
import { queueUpdate } from "@/lib/hangout-updates";
import { revalidateHangoutPage } from "@/lib/hangout-live";
import { prisma } from "@/lib/prisma";
import { goingUser } from "@/lib/rides";
import { recomputeRoutes, recomputeTransit } from "@/lib/routes";
import { geocodeAddress } from "@/lib/tomtom";

export type TransitActionResult = { error: string } | { success: true };

const uuid = z.string().uuid();
const direction = z.nativeEnum(RideDirection);
const mode = z.nativeEnum(TransitMode).default(TransitMode.TRANSIT);
const address = z.string().trim().min(1, "Add an address").max(300, "Address is too long");

const wording = {
  [RideDirection.PICKUP]: "getting there",
  [RideDirection.DROPOFF]: "getting home",
};

const personName = (user: { name: string | null; email: string }) =>
  user.name ?? user.email.split("@")[0];

/** A typed place as coordinates; the profile home is reused as is so no lookup is spent on it. */
async function place(
  text: string,
  home: { homeAddress: string | null; homeLat: number | null; homeLon: number | null }
) {
  if (text === home.homeAddress && home.homeLat !== null && home.homeLon !== null)
    return { address: text, lat: home.homeLat, lon: home.homeLon };
  const match = await geocodeAddress(text);
  return match && match !== "no-match" ? match : null;
}

/**
 * Where getting home starts: the chosen stop of this hangout, or its last stop with an address.
 * Only the hangout's own stops are allowed, so someone can leave early from an earlier one.
 */
async function stopPlace(
  hangoutId: string,
  stopId: string | null | undefined,
  home: { homeAddress: string | null; homeLat: number | null; homeLon: number | null }
) {
  const stop = await prisma.hangoutStop.findFirst({
    where: { hangoutId, address: { not: null }, ...(stopId ? { id: stopId } : {}) },
    orderBy: { position: "desc" },
    select: { address: true, lat: true, lon: true },
  });
  if (!stop?.address) return "no-stop" as const;
  if (stop.lat !== null && stop.lon !== null)
    return { address: stop.address, lat: stop.lat, lon: stop.lon };
  return place(stop.address, home);
}

const how = (value: TransitMode) => (value === TransitMode.UBER ? "an Uber" : "public transit");

/**
 * Marks the caller as taking public transit (or an Uber) for one direction (R4). Getting there starts from the
 * address they give; getting home starts at one of the hangout's stops (the last by default) and
 * needs where they end up. Choosing transit takes them off that direction's car lists (AC6).
 */
export async function setTransitAction(
  hangoutId: string,
  rideDirection: RideDirection,
  values: {
    start?: string;
    startStopId?: string | null;
    destination?: string | null;
    mode?: TransitMode;
  }
): Promise<TransitActionResult> {
  if (!uuid.safeParse(hangoutId).success) return { error: "Hangout not found" };
  const parsedDirection = direction.safeParse(rideDirection);
  const parsedMode = mode.safeParse(values.mode);
  if (!parsedMode.success) return { error: "That isn't a valid way to travel" };
  const start = address.safeParse(values.start ?? "");
  if (!parsedDirection.success) return { error: "That isn't a valid trip" };
  const needsDestination = rideDirection === RideDirection.DROPOFF;
  if (!needsDestination && !start.success) return { error: start.error.issues[0].message };
  if (values.startStopId && !uuid.safeParse(values.startStopId).success)
    return { error: "That stop isn't part of this hangout" };
  const destination = needsDestination ? address.safeParse(values.destination ?? "") : null;
  if (destination && !destination.success) return { error: destination.error.issues[0].message };

  const going = await goingUser(hangoutId);
  if (!going.user) return { error: going.error };
  const { user } = going;
  if (await prisma.hangoutCar.findFirst({ where: { hangoutId, driverId: user.id } }))
    return { error: "You're driving your own car" };

  const from = needsDestination
    ? await stopPlace(hangoutId, values.startStopId, user)
    : start.success
      ? await place(start.data, user)
      : null;
  if (from === "no-stop") return { error: "Pick a hangout stop that has an address" };
  const to = destination?.success ? await place(destination.data, user) : null;
  if (!from || (destination && !to)) return { error: "Couldn't find that address" };

  const key = { hangoutId, userId: user.id, direction: rideDirection };
  const data = {
    mode: parsedMode.data,
    startAddress: from.address,
    startLat: from.lat,
    startLon: from.lon,
    destAddress: to?.address ?? null,
    destLat: to?.lat ?? null,
    destLon: to?.lon ?? null,
  };
  const [dropped, existing] = await prisma.$transaction([
    prisma.hangoutPassenger.deleteMany({
      where: {
        hangoutId,
        direction: rideDirection,
        OR: [{ userId: user.id }, { viaUserId: user.id }],
      },
    }),
    prisma.hangoutTransit.findUnique({
      where: { hangoutId_userId_direction: key },
      select: { id: true },
    }),
    prisma.hangoutTransit.upsert({
      where: { hangoutId_userId_direction: key },
      create: { ...key, ...data },
      update: data,
    }),
  ]);
  await logHangoutEvent({
    hangoutId,
    actorId: user.id,
    kind: "rides.transit",
    summary: `{actor} takes ${how(parsedMode.data)} (${wording[rideDirection]})`,
    after: {
      direction: rideDirection,
      mode: parsedMode.data,
      from: from.address,
      to: to?.address ?? null,
    },
  });
  if (!existing)
    await queueUpdate(
      hangoutId,
      "Carpools",
      "—",
      `${personName(user)} takes ${how(parsedMode.data)} (${wording[rideDirection]})`
    );
  // Cars only need new times when one lost a stop (which re-plans transit too); otherwise just this plan.
  if (dropped.count > 0) await recomputeRoutes(hangoutId);
  else await recomputeTransit(hangoutId);
  revalidateHangoutPage(hangoutId);
  return { success: true };
}

/** Goes back to having no ride arranged for that direction. */
export async function clearTransitAction(
  hangoutId: string,
  rideDirection: RideDirection
): Promise<TransitActionResult> {
  if (!uuid.safeParse(hangoutId).success) return { error: "Hangout not found" };
  if (!direction.safeParse(rideDirection).success) return { error: "That isn't a valid trip" };

  const going = await goingUser(hangoutId);
  if (!going.user) return { error: going.error };

  const where = { hangoutId, userId: going.user.id, direction: rideDirection };
  const was = await prisma.hangoutTransit.findFirst({ where, select: { mode: true } });
  const cleared = await prisma.hangoutTransit.deleteMany({ where });
  if (cleared.count > 0)
    await logHangoutEvent({
      hangoutId,
      actorId: going.user.id,
      kind: "rides.transit",
      summary: `{actor} no longer takes ${how(was?.mode ?? TransitMode.TRANSIT)} (${wording[rideDirection]})`,
      before: { direction: rideDirection, mode: was?.mode },
    });
  if (cleared.count > 0)
    await queueUpdate(
      hangoutId,
      "Carpools",
      "—",
      `${personName(going.user)} no longer takes ${how(was?.mode ?? TransitMode.TRANSIT)} (${wording[rideDirection]})`
    );
  revalidateHangoutPage(hangoutId);
  return { success: true };
}
