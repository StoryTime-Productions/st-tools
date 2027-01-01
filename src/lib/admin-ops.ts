import { moveHangout } from "@/lib/hangout-time";
import {
  AttendanceStatus,
  PaymentMethod,
  RideDirection,
  StopType,
  TransitMode,
} from "@prisma/client";
import { z } from "zod";
import {
  addStopAction,
  cancelHangoutAction,
  createHangoutAction,
  deleteStopAction,
  lockInHangoutAction,
  moveStopAction,
  reopenAvailabilityAction,
  saveAvailabilityAction,
  setAttendanceAction,
  setAvailabilitySetupAction,
  updateHangoutAction,
  updatePastEventAction,
  updateStopAction,
} from "@/app/actions/hangouts";
import {
  assignPassengerAction,
  offerCarAction,
  recomputeRoutesAction,
  removeCarAction,
  unassignPassengerAction,
  updateCarAction,
} from "@/app/actions/carpools";
import { addCostAction, deleteCostAction, updateCostAction } from "@/app/actions/costs";
import {
  confirmPaymentAction,
  markRefundedAction,
  markSentAction,
  revertConfirmationAction,
  undoSentAction,
} from "@/app/actions/payments";
import { clearTransitAction, setTransitAction } from "@/app/actions/hangout-transit";
import { runAs } from "@/lib/api-actor";
import { resolveMember, type Member, type Problem } from "@/lib/api-people";
import {
  assignGuest,
  clearGuestTransit,
  findGuest,
  offerGuestCar,
  setGuestTransit,
  unassignGuest,
} from "@/lib/guest-rides";
import type { ApiCaller } from "@/lib/api-token";
import { prisma } from "@/lib/prisma";
import { openPastThread } from "@/lib/hangout-discord";
import { locateAddress } from "@/lib/tomtom";
import { logHangoutEvent, type HangoutEventKind } from "@/lib/hangout-events";
import { recomputeRoutes } from "@/lib/routes";

// What the admin can do in the app, as named operations Claude can call (spec past-hangouts-api, PH-5).
// A write calls the same server action the UI button calls, so every rule, side effect and timeline
// entry is the UI's. Actions that act as "me" run as the member being edited; the timeline entry
// says it was done through the token.

export class OpError extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409 | 422 = 422,
    readonly problems?: Problem[]
  ) {
    super(message);
  }
}

export interface Ctx {
  caller: ApiCaller;
  /** One member's id for a name, email, Discord id or id; throws a 422 listing candidates. */
  person: (ref: string, path?: string) => Promise<string>;
  /** Runs `fn` as the token owner. */
  admin: <T>(fn: () => Promise<T>) => Promise<T>;
  /** Runs `fn` as another member, for the actions that act as "me". */
  as: <T>(userId: string, fn: () => Promise<T>) => Promise<T>;
}

export function makeCtx(caller: ApiCaller): Ctx {
  const via = `API token "${caller.tokenName}"`;
  let members: Promise<Member[]> | null = null;
  const loadMembers = () =>
    (members ??= prisma.user.findMany({
      select: { id: true, name: true, email: true, discordId: true },
    }));
  return {
    caller,
    person: async (ref, path = "person") => {
      const found = resolveMember(ref, await loadMembers(), path);
      if (typeof found === "string") return found;
      throw new OpError(found.message, 422, [found]);
    },
    admin: (fn) => runAs(caller.user, via, fn),
    as: async (userId, fn) => {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new OpError("Member not found", 404);
      return runAs(user, via, fn);
    },
  };
}

/** What every server action answers: an error message, or success with optional extra fields. */
type ActionResult = { error: string } | { success: true; [key: string]: unknown };

function done(result: ActionResult | { confirmDrop: number }) {
  if ("confirmDrop" in result) {
    throw new OpError(
      `Saving this would delete the saved availability of ${result.confirmDrop} people. ` +
        "Confirm with the person you are acting for, then send the same call again with confirmDrop true.",
      409
    );
  }
  if ("error" in result) throw new OpError(String(result.error));
  const { success, ...rest } = result;
  void success;
  return rest;
}

export interface Op {
  summary: string;
  schema: z.ZodType;
  run: (args: never, ctx: Ctx) => Promise<unknown>;
}

function op<S extends z.ZodType>(
  summary: string,
  schema: S,
  run: (args: z.infer<S>, ctx: Ctx) => Promise<unknown>
): Op {
  return { summary, schema, run: run as Op["run"] };
}

/** The guest meant by `ref` on the hangout this car belongs to, if it is a guest. */
async function guestOnCar(carId: string, ref: string) {
  const car = await prisma.hangoutCar.findUnique({
    where: { id: carId },
    select: { hangoutId: true },
  });
  return car ? findGuest(car.hangoutId, ref) : null;
}

const id = z.string().uuid();
const person = z.string().min(1).max(120).describe("Member name, email, Discord id or member id");
const slot = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "YYYY-MM-DDTHH:mm, Toronto time");
const o = z.strictObject;
const text = (max: number) => z.string().trim().max(max).nullable().optional();

const stopInput = o({
  type: z.enum(StopType),
  title: z.string().min(1).max(120),
  address: text(300),
  durationMinutes: z.number().int().min(0).max(1440),
  arriveBy: z
    .string()
    .nullable()
    .optional()
    .describe("Day 1-14 and time, e.g. 1T19:30; null chains it after the previous stop"),
  notes: text(2000),
  bring: text(500),
  cashCents: z.number().int().min(0).max(1_000_000).nullable().optional(),
  costItemId: id.nullable().optional(),
});
const stopValues = (stop: z.infer<typeof stopInput>) => ({
  ...stop,
  address: stop.address ?? null,
  arriveBy: stop.arriveBy ?? null,
  notes: stop.notes ?? null,
  bring: stop.bring ?? null,
  cashCents: stop.cashCents ?? null,
});

const costFields = {
  title: z.string().min(1).max(120),
  amountCents: z.number().int().min(1).max(10_000_000),
  collector: person.describe("Who collects the money"),
  participants: z.array(person).max(200).describe("Who it is split between (only those Going pay)"),
  notes: text(1000),
};
const costValues = async (args: z.infer<z.ZodObject<typeof costFields>>, ctx: Ctx) => ({
  title: args.title,
  amountCents: args.amountCents,
  notes: args.notes ?? null,
  collectorId: await ctx.person(args.collector, "collector"),
  participantIds: await Promise.all(
    args.participants.map((ref) => ctx.person(ref, "participants"))
  ),
});

const point = z.discriminatedUnion("kind", [
  o({ kind: z.literal("HOME") }),
  o({ kind: z.literal("RIDER_HOME"), via: person.describe("Whose home it is") }),
  o({ kind: z.literal("COMMON"), address: z.string().min(1).max(300) }),
]);

/** The member who holds a cost's money; payments are confirmed as them. */
async function collectorOf(costId: string) {
  const cost = await prisma.hangoutCost.findUnique({
    where: { id: costId },
    select: { collectorId: true },
  });
  if (!cost) throw new OpError("Cost not found", 404);
  return cost.collectorId;
}

const hangoutId = id.describe("Hangout id from hangouts.list");

/** Logs a change made directly here, then redraws the routes it may have moved. */
async function changed(ctx: Ctx, hangoutId: string, kind: HangoutEventKind, summary: string) {
  await ctx.admin(async () => {
    await logHangoutEvent({ hangoutId, actorId: ctx.caller.user.id, kind, summary });
    await recomputeRoutes(hangoutId);
  });
}

async function guestOf(guestId: string) {
  const guest = await prisma.hangoutGuest.findUnique({
    where: { id: guestId },
    select: { id: true, name: true, hangoutId: true, drives: { select: { id: true } } },
  });
  if (!guest) throw new OpError("Guest not found", 404);
  return guest;
}

async function carOn(hangoutId: string, carId: string) {
  const car = await prisma.hangoutCar.findFirst({
    where: { id: carId, hangoutId },
    select: { id: true },
  });
  if (!car) throw new OpError("That car isn't on this hangout", 404);
}

const guestFields = {
  name: z.string().trim().min(1).max(80),
  plusOneOf: person.nullable().optional().describe("Member who brought them"),
  carId: id.nullable().optional().describe("Car they rode in; null takes them out"),
  note: text(300).describe("How they got there and back, in words"),
};

export const OPS: Record<string, Op> = {
  // ── Reading ────────────────────────────────────────────────────────────────
  "people.list": op(
    "Every member with id, email, Discord id, role and home address.",
    o({}),
    async () =>
      prisma.user.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          email: true,
          discordId: true,
          role: true,
          homeAddress: true,
        },
      })
  ),
  "items.list": op(
    "Bucket-list items (id, title, status). A hangout is made from a TODO item.",
    o({ status: z.enum(["TODO", "IN_PLAN", "DONE"]).optional() }),
    async ({ status }) =>
      prisma.bucketItem.findMany({
        where: status ? { status } : {},
        orderBy: { title: "asc" },
        take: 300,
        select: {
          id: true,
          title: true,
          status: true,
          notes: true,
          season: true,
          seasonYear: true,
        },
      })
  ),
  "hangouts.list": op("Every hangout with its status and locked-in time.", o({}), async () =>
    prisma.hangout.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        title: true,
        status: true,
        startSlot: true,
        availabilityDeadline: true,
        backfilledAt: true,
        _count: { select: { attendees: true, cars: true, costs: true, stops: true } },
      },
    })
  ),
  "hangout.get": op(
    "The whole hangout: availability per person, attendance, stops, cars and who rides, transit, costs with each share, guests and the last 20 timeline entries.",
    o({ hangoutId }),
    async ({ hangoutId }) => {
      const hangout = await prisma.hangout.findUnique({
        where: { id: hangoutId },
        include: {
          availability: { select: { userId: true, slots: true, user: { select: { name: true } } } },
          attendees: {
            select: { userId: true, status: true, commute: true, user: { select: { name: true } } },
          },
          stops: { orderBy: { position: "asc" } },
          cars: {
            include: {
              driver: { select: { name: true, homeAddress: true } },
              driverGuest: { select: { name: true } },
              riders: { select: { userId: true } },
              passengers: {
                select: {
                  userId: true,
                  direction: true,
                  pointKind: true,
                  viaUserId: true,
                  commonLabel: true,
                  user: { select: { name: true } },
                },
              },
            },
          },
          transit: {
            select: {
              userId: true,
              direction: true,
              mode: true,
              startAddress: true,
              destAddress: true,
              user: { select: { name: true } },
              guestId: true,
              guest: { select: { name: true } },
              route: true,
            },
          },
          costs: {
            orderBy: { position: "asc" },
            include: {
              collector: { select: { name: true } },
              participants: { select: { userId: true } },
              shares: {
                select: {
                  userId: true,
                  amountCents: true,
                  paidCents: true,
                  status: true,
                  method: true,
                  user: { select: { name: true } },
                },
              },
            },
          },
          guests: true,
          events: {
            orderBy: { at: "desc" },
            take: 20,
            select: { kind: true, summary: true, at: true },
          },
        },
      });
      if (!hangout) throw new OpError("Hangout not found", 404);
      const { stopRoute, ...rest } = hangout;
      void stopRoute;
      // the planned path is long and of no use to a caller: only how long it takes, or why not
      const transit = (rest.transit ?? []).map(({ route, ...row }) => {
        const plan = route as { minutes?: number; error?: string } | null;
        return { ...row, minutes: plan?.minutes ?? null, routeError: plan?.error ?? null };
      });
      return rest.transit ? { ...rest, transit } : rest;
    }
  ),

  // ── Hangout, dates and lock-in ──────────────────────────────────────────────
  "hangout.create": op(
    "Plan a hangout from a TODO bucket-list item. Posts the announcement to Discord like the UI does.",
    o({
      bucketItemId: id,
      title: z.string().min(1).max(120),
      description: text(5000),
    }),
    (args, ctx) =>
      ctx.admin(async () =>
        done(
          await createHangoutAction({
            ...args,
            description: args.description ?? null,
          })
        )
      )
  ),
  "hangout.update": op(
    "Change title or description. STBot manages the Discord thread.",
    o({
      hangoutId,
      title: z.string().min(1).max(120),
      description: text(5000),
    }),
    (args, ctx) =>
      ctx.admin(async () =>
        done(
          await updateHangoutAction({
            ...args,
            description: args.description ?? null,
          })
        )
      )
  ),
  "event.update": op(
    "Fix up a FINISHED event, quietly (nothing goes to Discord; logged on the timeline). Every field is optional and an absent one is left alone. members and guests are the full list of who came: a member left out is recorded as not there, and a guest left out is removed. A note says how that person got there and back; omit it to keep the saved one, send an empty string to clear it.",
    o({
      hangoutId,
      title: z.string().trim().min(1).max(100).optional(),
      description: text(500),
      place: z.string().trim().max(120).optional().describe("The main place's name"),
      startTime: z.string().optional().describe("HH:mm, the day is kept"),
      minutes: z
        .number()
        .int()
        .min(1)
        .max(1440)
        .optional()
        .describe("How long the main place lasted"),
      members: z
        .array(o({ person, note: text(300), carId: id.optional() }))
        .max(200)
        .optional(),
      guests: z
        .array(o({ name: z.string().trim().min(1).max(80), note: text(300), carId: id.optional() }))
        .max(100)
        .optional(),
    }),
    ({ members, ...args }, ctx) =>
      ctx.admin(async () =>
        done(
          await updatePastEventAction({
            ...args,
            members: members
              ? await Promise.all(
                  members.map(async (m) => ({
                    userId: await ctx.person(m.person, "members"),
                    note: m.note,
                    carId: m.carId,
                  }))
                )
              : undefined,
          })
        )
      )
  ),
  "hangout.thread": op(
    "Open a Discord thread for a hangout that has none. Posts in the hangouts channel.",
    o({ hangoutId }),
    ({ hangoutId }, ctx) =>
      ctx.admin(async () => {
        if (!(await openPastThread(hangoutId))) {
          throw new OpError("Couldn't open a thread: check the hangout and the Discord channel");
        }
        return { success: true };
      })
  ),
  "hangout.cancel": op("Cancel a hangout.", o({ hangoutId }), ({ hangoutId }, ctx) =>
    ctx.admin(async () => done(await cancelHangoutAction(hangoutId)))
  ),
  "availability.setup": op(
    "Set which days and hours people fill in, and the deadline. Dropping people's saved slots needs confirmDrop true.",
    o({
      hangoutId,
      dates: z.array(z.string()).min(1).max(60).describe("YYYY-MM-DD days"),
      startHour: z.number().int().min(0).max(23),
      endHour: z.number().int().min(1).max(24),
      deadline: z.string().nullable().describe("YYYY-MM-DDTHH:mm or null"),
      confirmDrop: z.boolean().optional(),
    }),
    ({ confirmDrop, ...values }, ctx) =>
      ctx.admin(async () => done(await setAvailabilitySetupAction(values, confirmDrop ?? false)))
  ),
  "hangout.lock": op(
    "Lock in the start time (YYYY-MM-DDTHH:mm, Toronto). Opens attendance.",
    o({ hangoutId, slot }),
    (args, ctx) =>
      ctx.admin(async () =>
        done(await lockInHangoutAction({ hangoutId: args.hangoutId, slot: args.slot }))
      )
  ),
  "hangout.reopen": op(
    "Unlock the time and go back to collecting availability.",
    o({ hangoutId }),
    ({ hangoutId }, ctx) => ctx.admin(async () => done(await reopenAvailabilityAction(hangoutId)))
  ),

  // ── Availability and attendance, as the member ──────────────────────────────
  "availability.set": op(
    "Replace one member's availability (slots like 2026-12-27T14:00, only while collecting). Empty clears it.",
    o({ hangoutId, person, slots: z.array(z.string()).max(6000) }),
    async (args, ctx) =>
      ctx.as(await ctx.person(args.person), async () =>
        done(await saveAvailabilityAction({ hangoutId: args.hangoutId, slots: args.slots }))
      )
  ),
  "attendance.set": op(
    "Set one member's attendance (GOING, MAYBE, NOT_GOING) on a locked-in hangout. Leaving GOING drops their car, rides and transit and re-splits costs.",
    o({ hangoutId, person, status: z.enum(AttendanceStatus) }),
    async (args, ctx) =>
      ctx.as(await ctx.person(args.person), async () =>
        done(await setAttendanceAction({ hangoutId: args.hangoutId, status: args.status }))
      )
  ),

  // ── Date and guests, past or future ─────────────────────────────────────────
  "hangout.time": op(
    "Move a locked-in hangout to any date and time, past or future, quietly.",
    o({ hangoutId, slot }),
    async (args, ctx) => {
      const hangout = await prisma.hangout.findUnique({
        where: { id: args.hangoutId },
        select: { status: true },
      });
      if (!hangout) throw new OpError("Hangout not found", 404);
      if (hangout.status !== "SCHEDULED") throw new OpError("Lock in a time first (hangout.lock)");
      await moveHangout(args.hangoutId, args.slot);
      await changed(ctx, args.hangoutId, "details.edited", `{actor} moved it to ${args.slot}`);
      return { startSlot: args.slot };
    }
  ),
  "guest.add": op(
    "Add someone without an account to any hangout, with the car they rode in or a travel note.",
    o({ hangoutId, ...guestFields }),
    async (args, ctx) => {
      if (!args.carId && !args.note)
        throw new OpError("Say how they got there: give a carId or a note");
      if (args.carId) await carOn(args.hangoutId, args.carId);
      const guest = await prisma.hangoutGuest.create({
        data: {
          hangoutId: args.hangoutId,
          name: args.name,
          carId: args.carId ?? null,
          commute: args.note || null,
          plusOneOfId: args.plusOneOf ? await ctx.person(args.plusOneOf, "plusOneOf") : null,
        },
        select: { id: true },
      });
      await changed(ctx, args.hangoutId, "details.edited", `{actor} added ${args.name}`);
      return { guestId: guest.id };
    }
  ),
  "guest.update": op(
    "Change a guest. An absent field is left alone.",
    o({ guestId: id, ...guestFields, name: guestFields.name.optional() }),
    async (args, ctx) => {
      const guest = await guestOf(args.guestId);
      if (args.carId) await carOn(guest.hangoutId, args.carId);
      await prisma.hangoutGuest.update({
        where: { id: guest.id },
        data: {
          name: args.name,
          carId: args.carId,
          commute: args.note === undefined ? undefined : args.note || null,
          plusOneOfId: args.plusOneOf
            ? await ctx.person(args.plusOneOf, "plusOneOf")
            : args.plusOneOf,
        },
      });
      await changed(ctx, guest.hangoutId, "details.edited", `{actor} edited ${guest.name}`);
      return { guestId: guest.id };
    }
  ),
  "guest.remove": op(
    "Remove a guest, along with the car they drove.",
    o({ guestId: id }),
    async ({ guestId }, ctx) => {
      const guest = await guestOf(guestId);
      await prisma.hangoutGuest.delete({ where: { id: guest.id } });
      await changed(ctx, guest.hangoutId, "details.edited", `{actor} removed ${guest.name}`);
      return { removed: guest.name };
    }
  ),
  "car.offerGuest": op(
    "Give a guest a car, with where they set off from.",
    o({
      guestId: id,
      seats: z.number().int().min(1).max(12),
      startAddress: z.string().trim().min(1).max(300),
    }),
    async (args, ctx) => {
      const guest = await guestOf(args.guestId);
      if (guest.drives) throw new OpError("They already have a car");
      const place = await locateAddress(args.startAddress);
      if (!place || "error" in place) {
        throw new OpError(place?.error ?? "Couldn't find that address");
      }
      const [, car] = await prisma.$transaction([
        // a driver is not also a passenger in someone else's car
        prisma.hangoutGuest.update({ where: { id: guest.id }, data: { carId: null } }),
        prisma.hangoutCar.create({
          data: {
            hangoutId: guest.hangoutId,
            driverGuestId: guest.id,
            seats: args.seats,
            startAddress: place.address,
            startLat: place.lat,
            startLon: place.lon,
          },
          select: { id: true },
        }),
      ]);
      await changed(ctx, guest.hangoutId, "rides.car-added", `{actor} added ${guest.name}'s car`);
      return { carId: car.id };
    }
  ),

  // ── Stops ───────────────────────────────────────────────────────────────────
  "stop.add": op("Add a stop to the itinerary.", o({ hangoutId, stop: stopInput }), (args, ctx) =>
    ctx.admin(async () => done(await addStopAction(args.hangoutId, stopValues(args.stop))))
  ),
  "stop.update": op("Replace a stop's details.", o({ stopId: id, stop: stopInput }), (args, ctx) =>
    ctx.admin(async () => done(await updateStopAction(args.stopId, stopValues(args.stop))))
  ),
  "stop.delete": op("Remove a stop.", o({ stopId: id }), ({ stopId }, ctx) =>
    ctx.admin(async () => done(await deleteStopAction(stopId)))
  ),
  "stop.move": op(
    "Move a stop one place earlier (-1) or later (1).",
    o({ stopId: id, direction: z.union([z.literal(-1), z.literal(1)]) }),
    (args, ctx) => ctx.admin(async () => done(await moveStopAction(args.stopId, args.direction)))
  ),

  // ── Commute, carpools, addresses ────────────────────────────────────────────
  "person.setHome": op(
    "Set a member's home address (located on the map). Used as their start for rides.",
    o({ person, address: z.string().min(1).max(300) }),
    async (args, ctx) => {
      const userId = await ctx.person(args.person);
      const place = await locateAddress(args.address);
      if (!place || "error" in place) {
        throw new OpError(place?.error ?? "Couldn't find that address");
      }
      await prisma.user.update({
        where: { id: userId },
        data: { homeAddress: place.address, homeLat: place.lat, homeLon: place.lon },
      });
      return { homeAddress: place.address };
    }
  ),
  "car.offer": op(
    "Give a Going member, or a guest by name, a car with N seats. homeAddress is the start: required for a guest, and for a member with none saved.",
    o({
      hangoutId,
      person,
      seats: z.number().int().min(1).max(12),
      homeAddress: z.string().max(300).optional(),
    }),
    async (args, ctx) => {
      const guest = await findGuest(args.hangoutId, args.person);
      if (guest)
        return ctx.admin(async () =>
          done(
            await offerGuestCar(
              ctx.caller.user.id,
              args.hangoutId,
              guest.id,
              args.seats,
              args.homeAddress
            )
          )
        );
      return ctx.as(await ctx.person(args.person), async () =>
        done(await offerCarAction(args.hangoutId, args.seats, args.homeAddress))
      );
    }
  ),
  "car.update": op(
    "Change a car's seats or start address.",
    o({
      carId: id,
      seats: z.number().int().min(1).max(12),
      startAddress: z.string().max(300).nullable(),
    }),
    (args, ctx) =>
      ctx.admin(async () =>
        done(
          await updateCarAction(args.carId, { seats: args.seats, startAddress: args.startAddress })
        )
      )
  ),
  "car.remove": op("Remove a car and its rides.", o({ carId: id }), ({ carId }, ctx) =>
    ctx.admin(async () => done(await removeCarAction(carId)))
  ),
  "ride.assign": op(
    "Put a Going member, or a guest by name, on a car's PICKUP (getting there) or DROPOFF (getting home) list, from their HOME, another RIDER_HOME, or a COMMON address.",
    o({ carId: id, person, direction: z.enum(RideDirection), point }),
    async (args, ctx) => {
      const guest = await guestOnCar(args.carId, args.person);
      const userId = guest ? null : await ctx.person(args.person);
      const chosen =
        args.point.kind === "RIDER_HOME"
          ? {
              kind: "RIDER_HOME" as const,
              viaUserId: await ctx.person(args.point.via, "point.via"),
            }
          : args.point;
      return ctx.admin(async () =>
        done(
          guest
            ? await assignGuest(ctx.caller.user.id, args.carId, guest.id, args.direction, chosen)
            : await assignPassengerAction(args.carId, userId!, args.direction, chosen)
        )
      );
    }
  ),
  "ride.unassign": op(
    "Take a member off a car's PICKUP or DROPOFF list.",
    o({ carId: id, person, direction: z.enum(RideDirection) }),
    async (args, ctx) => {
      const guest = await guestOnCar(args.carId, args.person);
      const userId = guest ? null : await ctx.person(args.person);
      return ctx.admin(async () =>
        done(
          guest
            ? await unassignGuest(ctx.caller.user.id, args.carId, guest.id, args.direction)
            : await unassignPassengerAction(args.carId, userId!, args.direction)
        )
      );
    }
  ),
  "routes.recompute": op(
    "Recompute every car's route times.",
    o({ hangoutId }),
    ({ hangoutId }, ctx) => ctx.admin(async () => done(await recomputeRoutesAction(hangoutId)))
  ),
  "transit.set": op(
    "Put a Going member on public transit, or in an Uber (mode UBER), for PICKUP (start address needed) or DROPOFF (startStopId and destination).",
    o({
      hangoutId,
      person,
      direction: z.enum(RideDirection),
      start: z.string().max(300).optional(),
      startStopId: id.nullable().optional(),
      destination: z.string().max(300).nullable().optional(),
      mode: z.enum(TransitMode).optional(),
    }),
    async ({ hangoutId, person: ref, direction, ...values }, ctx) => {
      const guest = await findGuest(hangoutId, ref);
      if (guest)
        return ctx.admin(async () =>
          done(await setGuestTransit(ctx.caller.user.id, hangoutId, guest.id, direction, values))
        );
      return ctx.as(await ctx.person(ref), async () =>
        done(await setTransitAction(hangoutId, direction, values))
      );
    }
  ),
  "transit.clear": op(
    "Remove a member's transit choice for one direction.",
    o({ hangoutId, person, direction: z.enum(RideDirection) }),
    async (args, ctx) => {
      const guest = await findGuest(args.hangoutId, args.person);
      if (guest)
        return ctx.admin(async () =>
          done(
            await clearGuestTransit(ctx.caller.user.id, args.hangoutId, guest.id, args.direction)
          )
        );
      return ctx.as(await ctx.person(args.person), async () =>
        done(await clearTransitAction(args.hangoutId, args.direction))
      );
    }
  ),

  // ── Costs and payments ──────────────────────────────────────────────────────
  "cost.add": op(
    "Add a cost item and split it.",
    o({ hangoutId, ...costFields }),
    async (args, ctx) => {
      const values = await costValues(args, ctx);
      return ctx.admin(async () => done(await addCostAction(args.hangoutId, values)));
    }
  ),
  "cost.update": op("Replace a cost item.", o({ costId: id, ...costFields }), async (args, ctx) => {
    const values = await costValues(args, ctx);
    return ctx.admin(async () => done(await updateCostAction(args.costId, values)));
  }),
  "cost.delete": op("Remove a cost item.", o({ costId: id }), ({ costId }, ctx) =>
    ctx.admin(async () => done(await deleteCostAction(costId)))
  ),
  "payment.sent": op(
    "Mark that a member says they paid (E_TRANSFER or CASH).",
    o({ costId: id, person, method: z.enum(PaymentMethod) }),
    async (args, ctx) =>
      ctx.as(await ctx.person(args.person), async () =>
        done(await markSentAction(args.costId, args.method))
      )
  ),
  "payment.undoSent": op(
    "Take back a member's 'sent'.",
    o({ costId: id, person }),
    async (args, ctx) =>
      ctx.as(await ctx.person(args.person), async () => done(await undoSentAction(args.costId)))
  ),
  "payment.confirm": op(
    "Confirm a member's payment, as the cost's collector.",
    o({ costId: id, person }),
    async (args, ctx) => {
      const userId = await ctx.person(args.person);
      return ctx.as(await collectorOf(args.costId), async () =>
        done(await confirmPaymentAction(args.costId, userId))
      );
    }
  ),
  "payment.revert": op(
    "Undo a confirmed payment, as the collector.",
    o({ costId: id, person }),
    async (args, ctx) => {
      const userId = await ctx.person(args.person);
      return ctx.as(await collectorOf(args.costId), async () =>
        done(await revertConfirmationAction(args.costId, userId))
      );
    }
  ),
  "payment.refund": op(
    "Mark a member refunded, as the collector.",
    o({ costId: id, person }),
    async (args, ctx) => {
      const userId = await ctx.person(args.person);
      return ctx.as(await collectorOf(args.costId), async () =>
        done(await markRefundedAction(args.costId, userId))
      );
    }
  ),
};

/** The catalog Claude reads first: every operation, what it does and its JSON input shape. */
export function catalog() {
  return Object.entries(OPS).map(([name, entry]) => ({
    op: name,
    summary: entry.summary,
    input: z.toJSONSchema(entry.schema, { io: "input", unrepresentable: "any" }),
  }));
}

/** Parses one call's arguments and runs it. Throws OpError for anything the caller can fix. */
export async function runOp(name: string, args: unknown, ctx: Ctx) {
  const entry = Object.hasOwn(OPS, name) ? OPS[name] : undefined;
  if (!entry) throw new OpError(`Unknown op "${name}". GET /api/v1/admin/ops lists them.`, 404);
  const parsed = entry.schema.safeParse(args);
  if (!parsed.success) {
    throw new OpError(
      "Invalid arguments",
      422,
      parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
    );
  }
  return (entry.run as (args: unknown, ctx: Ctx) => Promise<unknown>)(parsed.data, ctx);
}
