import { AttendanceStatus, StopType, type Prisma } from "@prisma/client";

// Editing a hangout's details after the fact: its name, a line about it, the place, when it started
// and how long it lasted, who came (members and guests) and how each got there. One engine behind
// the item editor and the admin API. `planEventEdit` is pure (it decides what to change and writes the
// before/after for the timeline); `applyEventEdit` runs the plan. Quiet by design: nothing here
// queues a Discord post.

export interface EventEdit {
  /** The hangout's name (the item's too). Blank or absent leaves it. */
  title?: string;
  /** Absent leaves it; blank or null clears it. */
  description?: string | null;
  /** The main place. Blank or absent leaves the stops alone. */
  place?: string;
  /** Clock time the event started, `HH:mm`; the day is kept. */
  startTime?: string;
  /** How long the main place lasted, in minutes. */
  minutes?: number;
  /** The members who came: the whole set. A member left out becomes Not going. Absent leaves it. */
  members?: { userId: string; note?: string | null; carId?: string }[];
  /** The guests who came: the whole set, matched by name. Absent leaves it. */
  guests?: { name: string; note?: string | null; carId?: string }[];
}

export interface LoadedEvent {
  id: string;
  title: string;
  description: string | null;
  startSlot: string | null;
  stops: { id: string; type: StopType; title: string; position: number; durationMinutes: number }[];
  attendees: {
    userId: string;
    status: AttendanceStatus;
    commute: string | null;
    user: { name: string | null; email: string };
  }[];
  guests: { id: string; name: string; commute: string | null }[];
  cars?: { id: string; driverId: string | null }[];
}

export type StopPlan =
  | {
      kind: "update";
      id: string;
      data: { title?: string; address?: null; durationMinutes?: number };
    }
  | {
      kind: "create";
      data: { position: number; type: StopType; title: string; durationMinutes: number };
    };

export interface EventPlan {
  hangout: { title?: string; description?: string | null; startSlot?: string };
  stop: StopPlan | null;
  members: { userId: string; note?: string | null; carId?: string }[];
  leaving: string[];
  guestsToDrop: string[];
  guestsToUpdate: { id: string; commute?: string | null; carId?: string }[];
  guestsToAdd: { name: string; commute: string | null; carId?: string }[];
  before: Record<string, string>;
  after: Record<string, string>;
  /** Nothing would change. */
  empty: boolean;
}

export class EventEditError extends Error {}

/** Nobody is added without a record of how they travelled: a car, or a note. */
const unrecorded = (name: string) =>
  new EventEditError(`Say how ${name} got there: pick a car or add a note.`);

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const nameKey = (name: string) => name.trim().toLowerCase();
const clean = (value: string | null | undefined) => value?.trim() || null;
const personName = (user: { name: string | null; email: string }) => user.name ?? user.email;

/** How long a place lasted, for the timeline: "2 h 35 min". */
const length = (minutes: number) =>
  [
    Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} h` : "",
    minutes % 60 ? `${minutes % 60} min` : "",
  ]
    .filter(Boolean)
    .join(" ") || "0 min";

/** Decides what an edit changes, and how the timeline should tell it. Throws `EventEditError`. */
export function planEventEdit(
  event: LoadedEvent,
  edit: EventEdit,
  memberNames: Map<string, string>
): EventPlan {
  const plan: EventPlan = {
    hangout: {},
    stop: null,
    members: [],
    leaving: [],
    guestsToDrop: [],
    guestsToUpdate: [],
    guestsToAdd: [],
    before: {},
    after: {},
    empty: true,
  };
  const mainStop = event.stops.find((stop) => stop.type !== StopType.COMMUTE);

  const title = clean(edit.title);
  if (title && title !== event.title) {
    plan.hangout.title = title;
    plan.before.title = event.title;
    plan.after.title = title;
  }

  if (edit.description !== undefined) {
    const description = clean(edit.description);
    if (description !== clean(event.description)) {
      plan.hangout.description = description;
      plan.before.description = event.description ?? "";
      plan.after.description = description ?? "";
    }
  }

  const place = clean(edit.place);
  if (edit.minutes !== undefined && !mainStop && !place) {
    throw new EventEditError("Add a place before giving a length.");
  }
  if (place || edit.minutes !== undefined) {
    if (mainStop) {
      const data: { title?: string; address?: null; durationMinutes?: number } = {};
      if (place && place !== mainStop.title) {
        // the old address described the old place
        data.title = place;
        data.address = null;
        plan.before.place = mainStop.title;
        plan.after.place = place;
      }
      if (edit.minutes !== undefined && edit.minutes !== mainStop.durationMinutes) {
        data.durationMinutes = edit.minutes;
        plan.before.length = length(mainStop.durationMinutes);
        plan.after.length = length(edit.minutes);
      }
      if (Object.keys(data).length > 0) plan.stop = { kind: "update", id: mainStop.id, data };
    } else if (place) {
      const minutes = edit.minutes ?? 60;
      plan.stop = {
        kind: "create",
        data: {
          position: event.stops.reduce((last, stop) => Math.max(last, stop.position + 1), 0),
          type: StopType.LOCATION,
          title: place,
          durationMinutes: minutes,
        },
      };
      plan.before.place = "";
      plan.after.place = place;
      if (edit.minutes !== undefined) plan.after.length = length(minutes);
    }
  }

  if (edit.startTime !== undefined) {
    if (!CLOCK.test(edit.startTime)) throw new EventEditError("Start time must look like 21:25.");
    if (!event.startSlot) throw new EventEditError("This event has no date to put a time on.");
    const startSlot = `${event.startSlot.slice(0, 10)}T${edit.startTime}`;
    if (startSlot !== event.startSlot) {
      plan.hangout.startSlot = startSlot;
      plan.before.start = event.startSlot.slice(11, 16);
      plan.after.start = edit.startTime;
    }
  }

  const onCar = (carId: string) => {
    if (!event.cars?.some((car) => car.id === carId))
      throw new EventEditError("That car isn't on this hangout.");
  };
  const wasGoing = event.attendees.filter((a) => a.status === AttendanceStatus.GOING);
  const noteChanges: string[] = [];
  if (edit.members !== undefined) {
    const wanted = new Set<string>();
    for (const member of edit.members) {
      if (wanted.has(member.userId)) continue;
      wanted.add(member.userId);
      const existing = event.attendees.find((a) => a.userId === member.userId);
      const note = member.note === undefined ? undefined : clean(member.note);
      const noteChanged = note !== undefined && note !== clean(existing?.commute);
      const joining = existing?.status !== AttendanceStatus.GOING;
      if (member.carId) onCar(member.carId);
      else if (
        joining &&
        !(note === undefined ? existing?.commute : note) &&
        !event.cars?.some((car) => car.driverId === member.userId)
      )
        throw unrecorded(memberNames.get(member.userId) ?? "that member");
      if (joining || noteChanged || member.carId) {
        plan.members.push({
          userId: member.userId,
          ...(note !== undefined ? { note } : {}),
          ...(member.carId ? { carId: member.carId } : {}),
        });
      }
      if (noteChanged && note)
        noteChanges.push(`${memberNames.get(member.userId) ?? "member"}: ${note}`);
    }
    plan.leaving = wasGoing.map((a) => a.userId).filter((userId) => !wanted.has(userId));
    const names = (ids: string[]) => ids.map((id) => memberNames.get(id) ?? id).join(", ");
    const nowGoing = [...wanted];
    const before = wasGoing.map((a) => personName(a.user)).join(", ");
    const after = names(nowGoing);
    if (plan.members.length > 0 || plan.leaving.length > 0) {
      plan.before.with = before;
      plan.after.with = after;
    }
  }

  if (edit.guests !== undefined) {
    const wanted = new Map<
      string,
      { name: string; note: string | null | undefined; carId?: string }
    >();
    for (const guest of edit.guests) {
      const key = nameKey(guest.name);
      if (key && !wanted.has(key)) {
        wanted.set(key, {
          name: guest.name.trim(),
          note: guest.note === undefined ? undefined : clean(guest.note),
          carId: guest.carId,
        });
      }
    }
    const have = new Map(event.guests.map((guest) => [nameKey(guest.name), guest]));
    plan.guestsToDrop = event.guests.filter((g) => !wanted.has(nameKey(g.name))).map((g) => g.id);
    for (const [key, guest] of wanted) {
      const existing = have.get(key);
      const car = guest.carId ? { carId: guest.carId } : {};
      if (guest.carId) onCar(guest.carId);
      if (!existing) {
        if (!guest.carId && !guest.note) throw unrecorded(guest.name);
        plan.guestsToAdd.push({ name: guest.name, commute: guest.note ?? null, ...car });
        if (guest.note) noteChanges.push(`${guest.name}: ${guest.note}`);
        continue;
      }
      const noteChanged = guest.note !== undefined && guest.note !== clean(existing.commute);
      if (noteChanged || guest.carId) {
        plan.guestsToUpdate.push({
          id: existing.id,
          ...(noteChanged ? { commute: guest.note } : {}),
          ...car,
        });
        if (noteChanged && guest.note) noteChanges.push(`${guest.name}: ${guest.note}`);
      }
    }
    if (plan.guestsToDrop.length + plan.guestsToAdd.length > 0) {
      plan.before.guests = event.guests.map((g) => g.name).join(", ");
      plan.after.guests = [...wanted.values()].map((g) => g.name).join(", ");
    }
  }
  if (noteChanges.length > 0) plan.after.gettingThere = noteChanges.join(" | ").slice(0, 600);

  plan.empty =
    Object.keys(plan.hangout).length === 0 &&
    plan.stop === null &&
    plan.members.length === 0 &&
    plan.leaving.length === 0 &&
    plan.guestsToDrop.length === 0 &&
    plan.guestsToUpdate.length === 0 &&
    plan.guestsToAdd.length === 0;
  return plan;
}

/** Runs a plan inside a transaction. The item's own title is kept in step by the caller. */
export async function applyEventEdit(
  tx: Prisma.TransactionClient,
  hangoutId: string,
  plan: EventPlan
) {
  if (Object.keys(plan.hangout).length > 0) {
    await tx.hangout.update({ where: { id: hangoutId }, data: plan.hangout });
  }
  if (plan.stop?.kind === "update") {
    await tx.hangoutStop.update({ where: { id: plan.stop.id }, data: plan.stop.data });
  } else if (plan.stop?.kind === "create") {
    await tx.hangoutStop.create({ data: { hangoutId, ...plan.stop.data } });
  }
  for (const member of plan.members) {
    const commute = member.note === undefined ? {} : { commute: member.note };
    await tx.hangoutAttendee.upsert({
      where: { hangoutId_userId: { hangoutId, userId: member.userId } },
      create: { hangoutId, userId: member.userId, status: AttendanceStatus.GOING, ...commute },
      update: { status: AttendanceStatus.GOING, ...commute },
    });
    if (member.carId) {
      await tx.hangoutRider.upsert({
        where: { hangoutId_userId: { hangoutId, userId: member.userId } },
        create: { hangoutId, userId: member.userId, carId: member.carId },
        update: { carId: member.carId },
      });
    }
  }
  if (plan.leaving.length > 0) {
    await tx.hangoutAttendee.updateMany({
      where: { hangoutId, userId: { in: plan.leaving } },
      data: { status: AttendanceStatus.NOT_GOING },
    });
  }
  if (plan.guestsToDrop.length > 0) {
    await tx.hangoutGuest.deleteMany({ where: { id: { in: plan.guestsToDrop } } });
  }
  for (const guest of plan.guestsToUpdate) {
    const { id, ...data } = guest;
    await tx.hangoutGuest.update({ where: { id }, data });
  }
  if (plan.guestsToAdd.length > 0) {
    await tx.hangoutGuest.createMany({
      data: plan.guestsToAdd.map((guest) => ({ hangoutId, ...guest })),
    });
  }
}

/** What to load for an event before planning an edit of it. */
export const EVENT_SELECT = {
  id: true,
  title: true,
  description: true,
  startSlot: true,
  stops: {
    select: { id: true, type: true, title: true, position: true, durationMinutes: true },
    orderBy: { position: "asc" },
  },
  attendees: {
    select: {
      userId: true,
      status: true,
      commute: true,
      user: { select: { name: true, email: true } },
    },
  },
  guests: { select: { id: true, name: true, commute: true } },
  cars: { select: { id: true, driverId: true } },
} satisfies Prisma.HangoutSelect;
