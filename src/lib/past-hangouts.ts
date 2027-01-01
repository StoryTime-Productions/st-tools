import {
  AttendanceStatus,
  HangoutStatus,
  RideDirection,
  StopType,
  type Prisma,
} from "@prisma/client";
import { z } from "zod";
import { backfillNotes, seasonOf } from "@/lib/bucket-list-backfill";
import { resolveMember, type Member, type Problem } from "@/lib/api-people";
import { MAX_BUCKET_TITLE, normalizeTitle } from "@/lib/bucket-list-core";
import { todayKey, torontoToUtc } from "@/lib/calendar";
import { splitCost } from "@/lib/costs";
import { logHangoutEvent } from "@/lib/hangout-events";
import { scheduleStops } from "@/lib/itinerary";
import { openPastThread } from "@/lib/hangout-discord";
import { hangoutEnd } from "@/lib/lifecycle";
import { prisma } from "@/lib/prisma";
import { recomputeRoutes } from "@/lib/routes";
import { locateAddress } from "@/lib/tomtom";
import { buildCommute, loadStops, type CommuteEnds, type LegInput } from "@/lib/transit-resolve";

// Past hangouts written through an API token (spec past-hangouts-api). Everything here is for an
// event that already happened: a thread of its own but no RSVP post or reminders, shares settled.

const SLOT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const MAX_CREATES_PER_HOUR = 30;

const text = (max: number) => z.string().trim().min(1).max(max);
/** A member: display name, email, or a numeric Discord id. */
const person = text(120);

const stopSchema = z
  .object({
    type: z.nativeEnum(StopType).default(StopType.LOCATION),
    title: text(120),
    address: text(200).optional(),
    durationMinutes: z.number().int().min(1).max(1440),
    notes: text(500).optional(),
  })
  .strict();

const legSchema = z
  .object({
    mode: z.enum(["walk", "bus", "metro", "train", "rem", "uber"]),
    line: text(60).optional(),
    from: text(120).optional(),
    to: text(120).optional(),
    minutes: z.number().int().min(1).max(300).optional(),
  })
  .strict();

const commuteSchema = z
  .object({
    person,
    /** "there" is getting to the hangout, "back" is getting home from it. */
    direction: z.enum(["there", "back"]),
    /** Where they set off (address or place); defaults to their saved home for "there". */
    from: text(200).optional(),
    /** Where they ended up; defaults to their saved home for "back". */
    to: text(200).optional(),
    /** `YYYY-MM-DDTHH:mm`, Toronto. Default: arriving for the first stop, or leaving when it ended. */
    leftAt: z.string().regex(SLOT, "Use YYYY-MM-DDTHH:mm").optional(),
    /** Door to door; otherwise the sum of the legs' times from the transit planner. */
    minutes: z.number().int().min(1).max(600).optional(),
    legs: z.array(legSchema).min(1).max(8),
  })
  .strict();

export const pastHangoutSchema = z
  .object({
    key: text(100).optional(),
    title: text(MAX_BUCKET_TITLE),
    description: text(1000).optional(),
    /** `YYYY-MM-DDTHH:mm`, Toronto time, on a day before today. */
    startSlot: z.string().regex(SLOT, "Use YYYY-MM-DDTHH:mm"),
    stops: z.array(stopSchema).min(1).max(20),
    attendees: z
      .array(z.object({ person, commute: text(300).optional() }).strict())
      .max(40)
      .default([]),
    guests: z
      .array(
        z
          .object({
            name: text(80),
            plusOneOf: person.optional(),
            /** The driver of the car they rode in; that driver must be in `cars`. */
            rodeWith: person.optional(),
            /** How they got there and back, when they were in no listed car. */
            commute: text(300).optional(),
          })
          .strict()
      )
      .max(40)
      .default([]),
    cars: z
      .array(
        z
          .object({
            driver: person,
            seats: z.number().int().min(1).max(12).default(4),
            startAddress: text(200).optional(),
            riders: z.array(person).max(12).default([]),
          })
          .strict()
      )
      .max(10)
      .default([]),
    /** Public-transit commutes: the lines and stations taken, matched to the real STM, REM and exo data. */
    commutes: z.array(commuteSchema).max(80).default([]),
    costs: z
      .array(
        z
          .object({
            title: text(120),
            amountCents: z.number().int().min(1).max(10_000_000),
            paidBy: person,
            /** Members who split it; everyone attending when left out. */
            splitBetween: z.array(person).min(1).max(40).optional(),
          })
          .strict()
      )
      .max(20)
      .default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    value.commutes.forEach((commute, index) => {
      const rides = commute.legs.filter((leg) => leg.mode !== "walk");
      rides.forEach((leg) => {
        const at = commute.legs.indexOf(leg);
        const need =
          leg.mode === "uber" ? [] : leg.mode === "rem" ? ["from", "to"] : ["line", "from", "to"];
        for (const key of need) {
          if (!leg[key as "line" | "from" | "to"]) {
            ctx.addIssue({
              code: "custom",
              path: ["commutes", index, "legs", at, key],
              message: `A ${leg.mode} leg needs ${key}`,
            });
          }
        }
      });
      if (rides.length === 0 && !(commute.from && commute.to)) {
        ctx.addIssue({
          code: "custom",
          path: ["commutes", index],
          message: "A walk-only commute needs from and to",
        });
      }
    });
    const day = value.startSlot.slice(0, 10);
    const date = new Date(`${day}T00:00:00Z`);
    const valid =
      !Number.isNaN(date.getTime()) &&
      date.toISOString().startsWith(day) &&
      +value.startSlot.slice(11, 13) < 24 &&
      +value.startSlot.slice(14, 16) < 60;
    if (!valid) ctx.addIssue({ code: "custom", path: ["startSlot"], message: "Not a real time" });
    else if (day < "2000-01-01" || day >= todayKey()) {
      ctx.addIssue({
        code: "custom",
        path: ["startSlot"],
        message: "Past hangouts must be on a day before today",
      });
    }
  });

export type PastHangoutInput = z.infer<typeof pastHangoutSchema>;

interface Plan {
  attendees: { userId: string; commute: string | null }[];
  guests: {
    name: string;
    plusOneOfId: string | null;
    rodeWithId: string | null;
    commute: string | null;
  }[];
  cars: { driverId: string; seats: number; startAddress: string | null; riderIds: string[] }[];
  costs: { title: string; amountCents: number; collectorId: string; participantIds: string[] }[];
  commutes: { userId: string; index: number }[];
}

/** A commute ready to store: one `hangout_transit` row, and what to tell the caller about it. */
export interface TransitRow {
  userId: string;
  direction: RideDirection;
  startAddress: string;
  startLat: number;
  startLon: number;
  destAddress: string | null;
  destLat: number | null;
  destLon: number | null;
  route: Prisma.InputJsonValue;
}

export interface CommuteSummary {
  person: string;
  direction: "there" | "back";
  minutes: number;
  /** True when some leg is a straight line because the planner could not draw the real path. */
  approximate: boolean;
  steps: string[];
  /** Things left out or guessed, e.g. a start point too far from the first station to be a walk. */
  warnings: string[];
}

/** Turns names into member ids and checks the people agree with each other; all problems at once. */
export function planPeople(input: PastHangoutInput, members: Member[]): Plan | Problem[] {
  const problems: Problem[] = [];
  const id = (ref: string, path: string) => {
    const found = resolveMember(ref, members, path);
    if (typeof found === "string") return found;
    problems.push(found);
    return null;
  };

  const attendees = input.attendees.flatMap((attendee, index) => {
    const userId = id(attendee.person, `attendees[${index}].person`);
    return userId ? [{ userId, commute: attendee.commute ?? null }] : [];
  });
  const going = new Set(attendees.map((attendee) => attendee.userId));
  if (going.size !== attendees.length && problems.length === 0) {
    problems.push({ path: "attendees", message: "The same member is listed twice" });
  }
  const mustAttend = (userId: string | null, path: string) => {
    if (userId && !going.has(userId)) {
      problems.push({ path, message: "This member is not in attendees" });
    }
    return userId;
  };

  const cars = input.cars.map((car, index) => {
    const driverId = mustAttend(id(car.driver, `cars[${index}].driver`), `cars[${index}].driver`);
    const riderIds = car.riders.flatMap((rider, at) => {
      const userId = mustAttend(
        id(rider, `cars[${index}].riders[${at}]`),
        `cars[${index}].riders[${at}]`
      );
      return userId ? [userId] : [];
    });
    return { driverId, seats: car.seats, startAddress: car.startAddress ?? null, riderIds };
  });
  const driverIds = cars.flatMap((car) => (car.driverId ? [car.driverId] : []));
  if (new Set(driverIds).size !== driverIds.length) {
    problems.push({ path: "cars", message: "A member drives two cars" });
  }
  const riding = cars.flatMap((car) => car.riderIds);
  if (new Set(riding).size !== riding.length || riding.some((rider) => driverIds.includes(rider))) {
    problems.push({ path: "cars", message: "A member is in more than one car" });
  }

  const guests = input.guests.map((guest, index) => {
    const plusOneOfId = guest.plusOneOf
      ? mustAttend(id(guest.plusOneOf, `guests[${index}].plusOneOf`), `guests[${index}].plusOneOf`)
      : null;
    let rodeWithId: string | null = null;
    if (guest.rodeWith) {
      rodeWithId = id(guest.rodeWith, `guests[${index}].rodeWith`);
      if (rodeWithId && !driverIds.includes(rodeWithId)) {
        problems.push({
          path: `guests[${index}].rodeWith`,
          message: "That member drives no car in cars",
        });
      }
    }
    return { name: guest.name, plusOneOfId, rodeWithId, commute: guest.commute ?? null };
  });

  const costs = input.costs.map((cost, index) => {
    const collectorId = mustAttend(
      id(cost.paidBy, `costs[${index}].paidBy`),
      `costs[${index}].paidBy`
    );
    const participantIds = cost.splitBetween
      ? cost.splitBetween.flatMap((ref, at) => {
          const userId = mustAttend(
            id(ref, `costs[${index}].splitBetween[${at}]`),
            `costs[${index}].splitBetween[${at}]`
          );
          return userId ? [userId] : [];
        })
      : [...going];
    if (participantIds.length === 0) {
      problems.push({ path: `costs[${index}]`, message: "Nobody to split this between" });
    }
    return { title: cost.title, amountCents: cost.amountCents, collectorId, participantIds };
  });

  const seen = new Set<string>();
  const commutes = input.commutes.flatMap((commute, index) => {
    const path = `commutes[${index}].person`;
    const userId = mustAttend(id(commute.person, path), path);
    if (!userId) return [];
    const key = `${userId}:${commute.direction}`;
    if (seen.has(key)) {
      problems.push({ path, message: `Two ${commute.direction} commutes for the same member` });
    }
    seen.add(key);
    return [{ userId, index }];
  });

  // everyone who came needs their travel recorded: a car, a commute or a note. Asked only once the
  // rest is right, so a mistyped name is not reported twice.
  if (!problems.length) {
    const travelled = new Set([
      ...driverIds,
      ...riding,
      ...commutes.map((commute) => commute.userId),
    ]);
    attendees.forEach((attendee, index) => {
      if (!attendee.commute && !travelled.has(attendee.userId)) {
        problems.push({
          path: `attendees[${index}]`,
          message: "Say how they got there: a car, a commute or a commute note",
        });
      }
    });
    guests.forEach((guest, index) => {
      if (!guest.commute && !input.guests[index].rodeWith) {
        problems.push({
          path: `guests[${index}]`,
          message: "Say how they got there: rodeWith or a commute note",
        });
      }
    });
  }

  if (problems.length) return problems;
  return {
    attendees,
    guests,
    cars: cars as Plan["cars"],
    costs: costs as Plan["costs"],
    commutes,
  };
}

type Tx = Prisma.TransactionClient;

type Point = { lat: number | null; lon: number | null };
interface Located {
  stops: Point[];
  cars: Point[];
}

/** Where each stop and car start is, for the commute map; unknown places are simply left off it. */
async function locate(input: PastHangoutInput): Promise<Located> {
  const point = async (text?: string): Promise<Point> => {
    const found = await place(text);
    return { lat: found?.lat ?? null, lon: found?.lon ?? null };
  };
  return {
    stops: await Promise.all(input.stops.map((stop) => point(stop.address))),
    cars: await Promise.all(input.cars.map((car) => point(car.startAddress))),
  };
}

/** One problem per stop or car address the map can't place: none of them may be saved. */
function unplaced(input: PastHangoutInput, located: Located): Problem[] {
  const check = (address: string | undefined, at: Point, path: string) =>
    address && at.lat === null ? [{ path, message: `Couldn't find "${address}" on the map` }] : [];
  return [
    ...input.stops.flatMap((stop, i) =>
      check(stop.address, located.stops[i], `stops[${i}].address`)
    ),
    ...input.cars.flatMap((car, i) =>
      check(car.startAddress, located.cars[i], `cars[${i}].startAddress`)
    ),
  ];
}

/** Draws the drives and opens the Discord thread. Best effort: the hangout is already saved. */
async function finish(hangoutId: string) {
  try {
    await recomputeRoutes(hangoutId, { past: true });
  } catch (error) {
    console.error("Past hangout routing failed", error);
  }
  await openPastThread(hangoutId);
}

/** Writes everything under a hangout; the caller has already cleared the old rows on a replace. */
async function writeChildren(
  tx: Tx,
  hangoutId: string,
  input: PastHangoutInput,
  plan: Plan,
  transit: TransitRow[],
  located: Located
) {
  await tx.hangoutStop.createMany({
    data: input.stops.map((stop, position) => ({
      hangoutId,
      position,
      type: stop.type,
      title: stop.title,
      address: stop.address ?? null,
      lat: located.stops[position]?.lat ?? null,
      lon: located.stops[position]?.lon ?? null,
      durationMinutes: stop.durationMinutes,
      notes: stop.notes ?? null,
    })),
  });
  await tx.hangoutAttendee.createMany({
    data: plan.attendees.map((attendee) => ({
      hangoutId,
      userId: attendee.userId,
      status: AttendanceStatus.GOING,
      commute: attendee.commute,
    })),
  });

  const carByDriver = new Map<string, string>();
  for (const [position, car] of plan.cars.entries()) {
    const row = await tx.hangoutCar.create({
      data: {
        hangoutId,
        driverId: car.driverId,
        seats: car.seats,
        startAddress: car.startAddress,
        startLat: located.cars[position]?.lat ?? null,
        startLon: located.cars[position]?.lon ?? null,
      },
      select: { id: true },
    });
    carByDriver.set(car.driverId, row.id);
    if (car.riderIds.length) {
      await tx.hangoutRider.createMany({
        data: car.riderIds.map((userId) => ({ hangoutId, carId: row.id, userId })),
      });
    }
  }
  if (plan.guests.length) {
    await tx.hangoutGuest.createMany({
      data: plan.guests.map((guest) => ({
        hangoutId,
        name: guest.name,
        plusOneOfId: guest.plusOneOfId,
        carId: guest.rodeWithId ? (carByDriver.get(guest.rodeWithId) ?? null) : null,
        commute: guest.commute,
      })),
    });
  }

  if (transit.length) {
    await tx.hangoutTransit.createMany({
      data: transit.map((row) => ({ hangoutId, ...row })),
    });
  }

  for (const [position, cost] of plan.costs.entries()) {
    const { each, collector } = splitCost(cost.amountCents, cost.participantIds.length);
    await tx.hangoutCost.create({
      data: {
        hangoutId,
        position,
        title: cost.title,
        amountCents: cost.amountCents,
        collectorId: cost.collectorId,
        participants: { create: cost.participantIds.map((userId) => ({ userId })) },
        // The event is over: everyone is already settled up.
        shares: {
          create: cost.participantIds.map((userId) => {
            const amountCents = userId === cost.collectorId ? collector : each;
            return { userId, amountCents, paidCents: amountCents, status: "CONFIRMED" as const };
          }),
        },
      },
    });
  }
}

function itemFields(input: PastHangoutInput, withWho: string[]) {
  const title = normalizeTitle(input.title);
  const firstPlace = input.stops.find((stop) => stop.type !== StopType.COMMUTE);
  const doneAt = hangoutEnd(
    input.startSlot,
    input.stops.map((stop) => ({ durationMinutes: stop.durationMinutes, arriveBy: null }))
  );
  return {
    title,
    notes: backfillNotes(
      firstPlace?.address ?? firstPlace?.title ?? null,
      withWho,
      input.description ?? null
    ),
    doneAt,
    ...seasonOf(new Date(`${input.startSlot.slice(0, 10)}T12:00:00Z`)),
  };
}

export type CreateResult =
  | { ok: true; id: string; created: boolean; commutes?: CommuteSummary[] }
  | { ok: false; status: 422 | 429 | 503; error: string; problems?: Problem[] };

export interface Caller {
  tokenId: string;
  tokenName: string;
  userId: string;
}

interface Home {
  id: string;
  name: string | null;
  email: string;
  discordId: string | null;
  homeAddress: string | null;
  homeLat: number | null;
  homeLon: number | null;
}

const clockMinutes = (slot: string) => +slot.slice(11, 13) * 60 + +slot.slice(14, 16);

/** A typed place as a point, or null when it cannot be put on the map (then the commute starts or ends at a station). */
async function place(text: string | undefined) {
  if (!text) return null;
  const found = await locateAddress(text);
  return found && !("error" in found) && found.lat !== null && found.lon !== null
    ? { name: found.address, lat: found.lat, lon: found.lon }
    : null;
}

const homeOf = (member: Home | undefined) =>
  member?.homeAddress && member.homeLat !== null && member.homeLon !== null
    ? { name: member.homeAddress, lat: member.homeLat, lon: member.homeLon }
    : null;

/**
 * Matches every commute's stations and lines to the real transit data, adds the walks, and times
 * the trip against the hangout (arriving for the first stop, or leaving when the last one ended).
 */
async function resolveCommutes(
  input: PastHangoutInput,
  plan: Plan,
  members: Home[],
  now: Date
): Promise<
  | { rows: TransitRow[]; summaries: CommuteSummary[] }
  | { problems: Problem[] }
  | { unavailable: string }
> {
  if (plan.commutes.length === 0) return { rows: [], summaries: [] };
  const stops = await loadStops();
  if ("error" in stops) {
    return {
      unavailable: `The transit planner is not reachable (${stops.error}); try again later, or send the commute as a note on the attendee`,
    };
  }

  const day = input.startSlot.slice(0, 10);
  const timed = input.stops.map((stop) => ({
    durationMinutes: stop.durationMinutes,
    arriveBy: null,
  }));
  const { times } = scheduleStops(input.startSlot, timed);
  const firstIndex = Math.max(
    0,
    input.stops.findIndex((stop) => stop.type !== StopType.COMMUTE)
  );
  const first = times[firstIndex];
  const arrive = torontoToUtc(day, "at" in first ? first.at : clockMinutes(input.startSlot));
  const finished = hangoutEnd(input.startSlot, timed);
  const lastPlace = [...input.stops].reverse().find((stop) => stop.type !== StopType.COMMUTE);

  const problems: Problem[] = [];
  const rows: TransitRow[] = [];
  const summaries: CommuteSummary[] = [];
  const computedAt = now.toISOString();

  for (const { userId, index } of plan.commutes) {
    const commute = input.commutes[index];
    const member = members.find((candidate) => candidate.id === userId);
    const there = commute.direction === "there";
    const given = commute.leftAt
      ? torontoToUtc(commute.leftAt.slice(0, 10), clockMinutes(commute.leftAt))
      : null;

    const ends: CommuteEnds = {
      origin:
        (await place(commute.from)) ?? (there ? homeOf(member) : await place(lastPlace?.address)),
      destination: (await place(commute.to)) ?? (there ? null : homeOf(member)),
    };
    const built = await buildCommute(
      {
        direction: commute.direction,
        legs: commute.legs as LegInput[],
        minutes: commute.minutes,
        leftAt: given ?? (there ? arrive : finished),
      },
      ends,
      `commutes[${index}]`,
      stops,
      place
    );
    if ("problems" in built) {
      problems.push(...built.problems);
      continue;
    }

    // With no stated time, "there" ends as the first stop starts and "back" starts as the last one ends.
    const startMs = given
      ? given.getTime()
      : there
        ? arrive.getTime() - built.plan.minutes * 60_000
        : finished.getTime();
    const route = {
      ...built.plan,
      start: new Date(startMs).toISOString(),
      end: new Date(startMs + built.plan.minutes * 60_000).toISOString(),
      computedAt,
    };
    const firstLeg = built.plan.legs[0];
    const lastLeg = built.plan.legs[built.plan.legs.length - 1];
    const startAt = ends.origin ?? firstLeg.from;
    const lastStop = input.stops[input.stops.length - 1];
    rows.push({
      userId,
      direction: there ? RideDirection.PICKUP : RideDirection.DROPOFF,
      startAddress:
        commute.from ??
        (there ? (member?.homeAddress ?? startAt.name) : (lastPlace?.address ?? lastStop.title)),
      startLat: startAt.lat,
      startLon: startAt.lon,
      destAddress: there ? null : (commute.to ?? member?.homeAddress ?? lastLeg.to.name),
      destLat: there ? null : (ends.destination ?? lastLeg.to).lat,
      destLon: there ? null : (ends.destination ?? lastLeg.to).lon,
      route: route as unknown as Prisma.InputJsonValue,
    });
    summaries.push({
      person: member?.name ?? member?.email ?? userId,
      direction: commute.direction,
      minutes: built.plan.minutes,
      approximate: built.approximate,
      steps: built.steps,
      warnings: built.warnings,
    });
  }
  return problems.length ? { problems } : { rows, summaries };
}

async function load(input: PastHangoutInput, now: Date) {
  const members: Home[] = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      discordId: true,
      homeAddress: true,
      homeLat: true,
      homeLon: true,
    },
  });
  const plan = planPeople(input, members);
  if (Array.isArray(plan)) return plan;
  const named = new Map(members.map((member) => [member.id, member.name ?? member.email]));
  const withWho = [
    ...plan.attendees.map((attendee) => named.get(attendee.userId) ?? ""),
    ...plan.guests.map((guest) => guest.name),
  ].filter(Boolean);
  const commutes = await resolveCommutes(input, plan, members, now);
  return { plan, withWho, commutes };
}

const invalid = (problems: Problem[]): CreateResult => ({
  ok: false,
  status: 422,
  error: "Some people or stations could not be matched",
  problems,
});

type Resolved = Awaited<ReturnType<typeof resolveCommutes>>;

/** The failure to send for a commute that could not be resolved, or null when it is fine. */
function commuteFailure(commutes: Resolved): CreateResult | null {
  if ("unavailable" in commutes) return { ok: false, status: 503, error: commutes.unavailable };
  if ("problems" in commutes) return invalid(commutes.problems);
  return null;
}

/** Makes the item and the hangout together. A retried `key` returns the first one instead. */
export async function createPastHangout(
  caller: Caller,
  input: PastHangoutInput,
  now = new Date()
): Promise<CreateResult> {
  if (input.key) {
    const existing = await prisma.hangout.findUnique({
      where: { apiTokenId_backfillKey: { apiTokenId: caller.tokenId, backfillKey: input.key } },
      select: { id: true },
    });
    if (existing) return { ok: true, id: existing.id, created: false };
  }
  const recent = await prisma.hangout.count({
    where: {
      apiTokenId: caller.tokenId,
      createdAt: { gte: new Date(now.getTime() - 3_600_000) },
    },
  });
  if (recent >= MAX_CREATES_PER_HOUR) {
    return { ok: false, status: 429, error: "Too many hangouts this hour, try again later" };
  }

  const loaded = await load(input, now);
  if (Array.isArray(loaded)) return invalid(loaded);
  const failure = commuteFailure(loaded.commutes);
  if (failure) return failure;
  const { plan } = loaded;
  const { rows, summaries } = loaded.commutes as Extract<Resolved, { rows: TransitRow[] }>;

  const item = itemFields(input, loaded.withWho);
  const located = await locate(input);
  const lost = unplaced(input, located);
  if (lost.length) return invalid(lost);
  const id = await prisma.$transaction(async (tx) => {
    const created = await tx.bucketItem.create({
      data: { ...item, status: "DONE", suggestedById: caller.userId },
      select: { id: true },
    });
    const hangout = await tx.hangout.create({
      data: {
        title: item.title,
        description: input.description ?? null,
        status: HangoutStatus.SCHEDULED,
        startSlot: input.startSlot,
        bucketItemId: created.id,
        backfilledAt: now,
        apiTokenId: caller.tokenId,
        backfillKey: input.key ?? null,
      },
      select: { id: true },
    });
    await writeChildren(tx, hangout.id, input, plan, rows, located);
    return hangout.id;
  });

  await logHangoutEvent({
    hangoutId: id,
    actorId: caller.userId,
    kind: "import.api",
    summary: `{actor} added this past hangout through API token "${caller.tokenName}"`,
    after: {
      people: plan.attendees.length,
      guests: plan.guests.length,
      stops: input.stops.length,
      commutes: rows.length,
    },
  });
  await finish(id);
  return { ok: true, id, created: true, commutes: summaries };
}

export type ReplaceResult = CreateResult | { ok: false; status: 404; error: string };

/** The hangouts this token made; a replace or delete on any other id is a 404. */
const mine = (caller: Caller, id: string) => ({
  id,
  apiTokenId: caller.tokenId,
  backfilledAt: { not: null },
});

/** Replaces everything of one of this token's hangouts with `input`. */
export async function replacePastHangout(
  caller: Caller,
  id: string,
  input: PastHangoutInput
): Promise<ReplaceResult> {
  const found = await prisma.hangout.findFirst({
    where: mine(caller, id),
    select: { bucketItemId: true },
  });
  if (!found) return { ok: false, status: 404, error: "Hangout not found" };
  const loaded = await load(input, new Date());
  if (Array.isArray(loaded)) return invalid(loaded);
  const failure = commuteFailure(loaded.commutes);
  if (failure) return failure;
  const { plan } = loaded;
  const { rows, summaries } = loaded.commutes as Extract<Resolved, { rows: TransitRow[] }>;

  const item = itemFields(input, loaded.withWho);
  const located = await locate(input);
  const lost = unplaced(input, located);
  if (lost.length) return invalid(lost);
  await prisma.$transaction(async (tx) => {
    await tx.hangoutStop.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutAttendee.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutGuest.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutCar.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutCost.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutTransit.deleteMany({ where: { hangoutId: id } });
    await tx.hangout.update({
      where: { id },
      data: {
        title: item.title,
        description: input.description ?? null,
        startSlot: input.startSlot,
      },
    });
    if (found.bucketItemId) {
      await tx.bucketItem.update({ where: { id: found.bucketItemId }, data: item });
    }
    await writeChildren(tx, id, input, plan, rows, located);
  });

  await logHangoutEvent({
    hangoutId: id,
    actorId: caller.userId,
    kind: "import.api",
    summary: `{actor} replaced this past hangout through API token "${caller.tokenName}"`,
    after: {
      people: plan.attendees.length,
      guests: plan.guests.length,
      stops: input.stops.length,
      commutes: rows.length,
    },
  });
  await finish(id);
  return { ok: true, id, created: false, commutes: summaries };
}

/** Deletes one of this token's hangouts, and its item when the item has no photos and no other hangout. */
export async function deletePastHangout(caller: Caller, id: string) {
  const found = await prisma.hangout.findFirst({
    where: mine(caller, id),
    select: {
      bucketItemId: true,
      bucketItem: { select: { driveFolderId: true, _count: { select: { hangouts: true } } } },
    },
  });
  if (!found) return false;
  await prisma.$transaction(async (tx) => {
    await tx.hangout.delete({ where: { id } });
    const item = found.bucketItem;
    if (found.bucketItemId && item && !item.driveFolderId && item._count.hangouts === 1) {
      await tx.bucketItem.delete({ where: { id: found.bucketItemId } });
    }
  });
  return true;
}

export async function listPastHangouts(caller: Caller) {
  const rows = await prisma.hangout.findMany({
    where: { apiTokenId: caller.tokenId, backfilledAt: { not: null } },
    orderBy: { startSlot: "desc" },
    take: 200,
    select: {
      id: true,
      title: true,
      startSlot: true,
      backfillKey: true,
      _count: { select: { attendees: true, guests: true, stops: true, cars: true } },
    },
  });
  return rows.map(({ _count, ...row }) => ({ ...row, ..._count }));
}
