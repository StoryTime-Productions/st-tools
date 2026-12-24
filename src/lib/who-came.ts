import type { HangoutCarItem, HangoutDetail, HangoutTransitItem } from "@/lib/hangouts";

/** How one person got to, or home from, a hangout. */
export type TripLine =
  | { kind: "drove"; passengers: string[] }
  | { kind: "rode"; driver: string }
  | { kind: "transit"; row: HangoutTransitItem }
  | { kind: "none" };

export interface Guest {
  id: string;
  name: string;
  /** The driver of the car they rode in. */
  rodeWith: string | null;
  /** The free-text note on how they got there and back. */
  note: string | null;
}

export interface WhoCameRow {
  userId: string;
  name: string;
  drove: boolean;
  there: TripLine;
  back: TripLine;
  /** The free-text commute note, shown when it is all there is or as extra detail. */
  note: string | null;
  /** Guests this member brought. */
  guests: Guest[];
}

export interface WhoCame {
  rows: WhoCameRow[];
  /** Guests with no member who brought them. */
  otherGuests: Guest[];
  /** Everyone counted: going members plus guests. */
  headcount: { members: number; guests: number };
}

const named = (people: string[]) => people.filter(Boolean);

/** Who is in the car for a direction: riders (past hangouts) plus assigned passengers. */
function inCar(car: HangoutCarItem, direction: "PICKUP" | "DROPOFF") {
  const assigned = direction === "PICKUP" ? car.pickups : car.dropoffs;
  return new Set([...car.riders.map((rider) => rider.userId), ...assigned.map((p) => p.userId)]);
}

/** Folds the loaded hangout into one row per member who came, in A's person-by-person layout. */
export function whoCame(
  detail: Pick<HangoutDetail, "attendees" | "guests" | "cars" | "transit">
): WhoCame {
  const going = detail.attendees.filter((attendee) => attendee.status === "GOING");
  const driverOf = (carId: string | null) => detail.cars.find((car) => car.id === carId)?.driver;
  const guestOf = (guest: HangoutDetail["guests"][number]): Guest => ({
    id: guest.id,
    name: guest.name,
    rodeWith: driverOf(guest.carId)?.name ?? null,
    note: guest.commute,
  });

  const trip = (userId: string, direction: "PICKUP" | "DROPOFF"): TripLine => {
    const mine = detail.cars.find((car) => car.driver.userId === userId);
    if (mine) {
      const others = [...inCar(mine, direction)].filter((id) => id !== userId);
      const names = going
        .filter((attendee) => others.includes(attendee.userId))
        .map((attendee) => attendee.name);
      const guests = detail.guests.filter((guest) => guest.carId === mine.id).map((g) => g.name);
      return { kind: "drove", passengers: named([...names, ...guests]) };
    }
    const row = detail.transit.find((t) => t.userId === userId && t.direction === direction);
    if (row) return { kind: "transit", row };
    const car = detail.cars.find((candidate) => inCar(candidate, direction).has(userId));
    if (car) return { kind: "rode", driver: car.driver.name };
    return { kind: "none" };
  };

  const rows = going.map((attendee) => ({
    userId: attendee.userId,
    name: attendee.name,
    drove: detail.cars.some((car) => car.driver.userId === attendee.userId),
    there: trip(attendee.userId, "PICKUP"),
    back: trip(attendee.userId, "DROPOFF"),
    note: attendee.commute,
    guests: detail.guests.filter((g) => g.plusOneOfId === attendee.userId).map(guestOf),
  }));
  const bringers = new Set(rows.map((row) => row.userId));
  return {
    rows,
    otherGuests: detail.guests
      .filter((g) => !g.plusOneOfId || !bringers.has(g.plusOneOfId))
      .map(guestOf),
    headcount: { members: going.length, guests: detail.guests.length },
  };
}
