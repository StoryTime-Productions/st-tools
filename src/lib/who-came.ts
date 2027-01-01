import type { HangoutCarItem, HangoutDetail, HangoutTransitItem } from "@/lib/hangouts";

type Detail = Pick<HangoutDetail, "attendees" | "guests" | "cars" | "transit" | "stops">;

/** A member who never set a name is stored under their email; show the part before the @. */
const shortName = (name: string) => (/^\S+@\S+$/.test(name) ? name.split("@")[0] : name);

const going = (detail: Pick<Detail, "attendees">) =>
  detail.attendees.filter((attendee) => attendee.status === "GOING");

/** Everyone who was there, by name only; how they travelled is in the commute section. */
export function whoCame(detail: Pick<Detail, "attendees" | "guests">) {
  return {
    members: going(detail).map((a) => ({
      id: a.userId,
      name: shortName(a.name),
      ...(a.avatarUrl ? { avatarUrl: a.avatarUrl } : {}),
    })),
    guests: detail.guests.map((guest) => ({ id: guest.id, name: guest.name })),
  };
}

export type WhoCame = ReturnType<typeof whoCame>;

/** Who is in the car for a direction: riders (past hangouts) plus assigned passengers. */
function inCar(car: HangoutCarItem, direction: "PICKUP" | "DROPOFF") {
  const assigned = direction === "PICKUP" ? car.pickups : car.dropoffs;
  return new Set([...car.riders.map((rider) => rider.userId), ...assigned.map((p) => p.userId)]);
}

export interface DirectionRiders {
  /** `index` is the car's place in the hangout, which is what picks its colour on the map. */
  cars: {
    id: string;
    index: number;
    driver: string;
    riders: string[];
    /** Where this leg starts and ends, when both are known. */
    route: { from: string; to: string } | null;
  }[];
  /** `index` is the rider's place among transit riders, matching their colour on the map. */
  transit: { index: number; name: string; row: HangoutTransitItem }[];
  /** Everyone else who was there, so nobody drops off the list for want of a recorded ride. */
  others: { id: string; name: string; note: string | null }[];
}

/** One direction of the commute: who drove whom, who took transit, and who is left. */
export function ridersFor(detail: Detail, direction: "PICKUP" | "DROPOFF"): DirectionRiders {
  const members = going(detail);
  const riding = detail.transit.filter((row) => row.direction === direction);
  const order = [...new Set(detail.transit.map((row) => row.userId))];
  const placed = new Set([
    ...riding.map((row) => row.userId),
    ...detail.cars.flatMap((car) => [car.driver.userId, ...inCar(car, direction)]),
  ]);
  const end = direction === "PICKUP" ? detail.stops[0] : detail.stops.at(-1);
  const cars = detail.cars.map((car, index) => {
    const inside = inCar(car, direction);
    const atVenue = Boolean(car.startAddress) && car.startAddress === end?.address;
    // the street is enough to place it; city and postcode would wrap every line
    const start = car.startAddress?.split(",")[0];
    const route =
      start && end && !atVenue
        ? direction === "PICKUP"
          ? { from: start, to: end.title }
          : { from: end.title, to: start }
        : null;
    const riders = [
      ...members
        .filter((a) => a.userId !== car.driver.userId && inside.has(a.userId))
        .map((a) => shortName(a.name)),
      ...detail.guests
        .filter((guest) => guest.carId === car.id || inside.has(guest.id))
        .map((guest) => guest.name),
    ];
    return { id: car.id, index, route, driver: shortName(car.driver.name), riders, atVenue };
  });
  return {
    // a host who lives at the last stop drives nobody home: there is no trip to list
    cars: cars
      .filter((car) => !(direction === "DROPOFF" && car.atVenue && car.riders.length === 0))
      .map(({ id, index, route, driver, riders }) => ({ id, index, route, driver, riders })),
    transit: riding.map((row) => ({
      index: order.indexOf(row.userId),
      name: shortName(row.name),
      row,
    })),
    others: [
      ...members
        .filter((a) => !placed.has(a.userId))
        .map((a) => ({ id: a.userId, name: shortName(a.name), note: a.commute })),
      ...detail.guests
        .filter((guest) => !guest.carId && !placed.has(guest.id))
        .map((guest) => ({ id: guest.id, name: guest.name, note: guest.commute })),
    ],
  };
}
