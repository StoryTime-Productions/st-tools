import { AttendanceStatus, HangoutStatus, StopType, type Prisma } from "@prisma/client";
import { z } from "zod";
import { backfillNotes, seasonOf } from "@/lib/bucket-list-backfill";
import { resolveMember, type Member, type Problem } from "@/lib/api-people";
import { MAX_BUCKET_TITLE, normalizeTitle } from "@/lib/bucket-list-core";
import { todayKey } from "@/lib/calendar";
import { splitCost } from "@/lib/costs";
import { logHangoutEvent } from "@/lib/hangout-events";
import { hangoutEnd } from "@/lib/lifecycle";
import { prisma } from "@/lib/prisma";

// Past hangouts written through an API token (spec past-hangouts-api). Everything here is for an
// event that already happened: no Discord, no reminders, shares written settled.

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
            commute: text(300).optional(),
            /** The driver of the car they rode in; that driver must be in `cars`. */
            rodeWith: person.optional(),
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
    commute: string | null;
    plusOneOfId: string | null;
    rodeWithId: string | null;
  }[];
  cars: { driverId: string; seats: number; startAddress: string | null; riderIds: string[] }[];
  costs: { title: string; amountCents: number; collectorId: string; participantIds: string[] }[];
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
    return { name: guest.name, commute: guest.commute ?? null, plusOneOfId, rodeWithId };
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

  if (problems.length) return problems;
  return {
    attendees,
    guests,
    cars: cars as Plan["cars"],
    costs: costs as Plan["costs"],
  };
}

type Tx = Prisma.TransactionClient;

/** Writes everything under a hangout; the caller has already cleared the old rows on a replace. */
async function writeChildren(tx: Tx, hangoutId: string, input: PastHangoutInput, plan: Plan) {
  await tx.hangoutStop.createMany({
    data: input.stops.map((stop, position) => ({
      hangoutId,
      position,
      type: stop.type,
      title: stop.title,
      address: stop.address ?? null,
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
  for (const car of plan.cars) {
    const row = await tx.hangoutCar.create({
      data: {
        hangoutId,
        driverId: car.driverId,
        seats: car.seats,
        startAddress: car.startAddress,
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
        commute: guest.commute,
        plusOneOfId: guest.plusOneOfId,
        carId: guest.rodeWithId ? (carByDriver.get(guest.rodeWithId) ?? null) : null,
      })),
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
  | { ok: true; id: string; created: boolean }
  | { ok: false; status: 422 | 429; error: string; problems?: Problem[] };

export interface Caller {
  tokenId: string;
  tokenName: string;
  userId: string;
}

async function load(input: PastHangoutInput) {
  const members = await prisma.user.findMany({
    select: { id: true, name: true, email: true, discordId: true },
  });
  const plan = planPeople(input, members);
  if (Array.isArray(plan)) return plan;
  const named = new Map(members.map((member) => [member.id, member.name ?? member.email]));
  const withWho = [
    ...plan.attendees.map((attendee) => named.get(attendee.userId) ?? ""),
    ...plan.guests.map((guest) => guest.name),
  ].filter(Boolean);
  return { plan, withWho };
}

const invalid = (problems: Problem[]): CreateResult => ({
  ok: false,
  status: 422,
  error: "Some people could not be matched",
  problems,
});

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

  const loaded = await load(input);
  if (Array.isArray(loaded)) return invalid(loaded);
  const { plan } = loaded;

  const item = itemFields(input, loaded.withWho);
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
    await writeChildren(tx, hangout.id, input, plan);
    return hangout.id;
  });

  await logHangoutEvent({
    hangoutId: id,
    actorId: caller.userId,
    kind: "import.api",
    summary: `{actor} added this past hangout through API token "${caller.tokenName}"`,
    after: { people: plan.attendees.length, guests: plan.guests.length, stops: input.stops.length },
  });
  return { ok: true, id, created: true };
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
  const loaded = await load(input);
  if (Array.isArray(loaded)) return invalid(loaded);
  const { plan } = loaded;

  const item = itemFields(input, loaded.withWho);
  await prisma.$transaction(async (tx) => {
    await tx.hangoutStop.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutAttendee.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutGuest.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutCar.deleteMany({ where: { hangoutId: id } });
    await tx.hangoutCost.deleteMany({ where: { hangoutId: id } });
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
    await writeChildren(tx, id, input, plan);
  });

  await logHangoutEvent({
    hangoutId: id,
    actorId: caller.userId,
    kind: "import.api",
    summary: `{actor} replaced this past hangout through API token "${caller.tokenName}"`,
    after: { people: plan.attendees.length, guests: plan.guests.length, stops: input.stops.length },
  });
  return { ok: true, id, created: false };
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
