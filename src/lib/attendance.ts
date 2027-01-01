import { AttendanceStatus, HangoutStatus } from "@prisma/client";
import { resplitCosts } from "@/lib/cost-shares";
import { logHangoutEvent } from "@/lib/hangout-events";
import { hangoutEnded, hasEnded } from "@/lib/hangouts";
import { prisma } from "@/lib/prisma";
import { clearFromRides } from "@/lib/rides";
import { recomputeRoutes } from "@/lib/routes";

export const ENDED = "This hangout has already ended";
export const NOT_SCHEDULED = "Hangout is not scheduled";
export const NO_TRAVEL = "Say how they got there: add them with a travel note or a car";

async function hasTravel(hangoutId: string, userId: string) {
  const where = { hangoutId, userId };
  const [noted, car, ride, rider, transit] = await Promise.all([
    prisma.hangoutAttendee.findFirst({
      where: { ...where, commute: { not: null } },
      select: { userId: true },
    }),
    prisma.hangoutCar.findFirst({ where: { hangoutId, driverId: userId }, select: { id: true } }),
    prisma.hangoutPassenger.findFirst({ where, select: { id: true } }),
    prisma.hangoutRider.findFirst({ where, select: { userId: true } }),
    prisma.hangoutTransit.findFirst({ where, select: { id: true } }),
  ]);
  return Boolean(noted || car || ride || rider || transit);
}

/**
 * Sets one member's attendance (Scheduled and not ended only). Leaving Going drops their rides, transit
 * choice and car, then routes and cost shares are recomputed. Returns an error message or null.
 */
export async function applyAttendance(
  hangoutId: string,
  userId: string,
  status: AttendanceStatus
): Promise<string | null> {
  const hangout = await prisma.hangout.findUnique({
    where: { id: hangoutId },
    select: { status: true },
  });
  if (hangout?.status !== HangoutStatus.SCHEDULED) return NOT_SCHEDULED;
  if (await hangoutEnded(hangoutId)) return ENDED;

  const key = { hangoutId, userId };
  // an admin correcting a finished event may add someone only once their travel is on record
  if (status === AttendanceStatus.GOING && (await hasEnded(hangoutId))) {
    if (!(await hasTravel(hangoutId, userId))) return NO_TRAVEL;
  }
  await prisma.$transaction([
    prisma.hangoutAttendee.upsert({
      where: { hangoutId_userId: key },
      create: { ...key, status },
      update: { status },
    }),
    ...(status === AttendanceStatus.GOING
      ? []
      : [
          clearFromRides(hangoutId, userId),
          prisma.hangoutTransit.deleteMany({ where: key }),
          prisma.hangoutCar.deleteMany({ where: { hangoutId, driverId: userId } }),
        ]),
  ]);

  await logHangoutEvent({
    hangoutId,
    actorId: userId,
    kind: "attendance.changed",
    summary: `{actor} ${
      status === AttendanceStatus.GOING
        ? "is going"
        : status === AttendanceStatus.MAYBE
          ? "might come"
          : "is not going"
    }`,
    after: { status },
  });

  if (status !== AttendanceStatus.GOING) await recomputeRoutes(hangoutId);
  await resplitCosts(hangoutId);
  return null;
}
