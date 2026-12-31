import { describe, expect, it } from "vitest";
import type { HangoutCarItem, HangoutDetail, HangoutTransitItem } from "@/lib/hangouts";
import { ridersFor, whoCame } from "@/lib/who-came";

const person = (id: string, name: string) => ({
  userId: id,
  name,
  homeAddress: null,
  homeLat: null,
  homeLon: null,
});
const attendee = (id: string, name: string, status = "GOING", commute: string | null = null) =>
  ({
    userId: id,
    name,
    status,
    commute,
    needsRide: { pickup: false, dropoff: false },
  }) as HangoutDetail["attendees"][number];
const car: HangoutCarItem = {
  id: "car1",
  seats: 4,
  startAddress: null,
  startLat: null,
  startLon: null,
  commonPoint: null,
  commonLat: null,
  commonLon: null,
  schedule: null,
  driver: person("maya", "Maya"),
  riders: [{ ...person("dev", "Dev"), atCommonPoint: false }],
  pickups: [],
  dropoffs: [],
};
const transit = (userId: string, direction: "PICKUP" | "DROPOFF"): HangoutTransitItem => ({
  userId,
  name: userId,
  direction,
  mode: "TRANSIT",
  startAddress: "x",
  startLat: 1,
  startLon: 2,
  destAddress: null,
  destLat: null,
  destLon: null,
  route: null,
});

const base = {
  attendees: [
    attendee("maya", "Maya"),
    attendee("dev", "Dev"),
    attendee("ines", "Ines", "GOING", "Walked"),
    attendee("sam", "sam.r@example.com"),
    attendee("zed", "Zed", "NOT_GOING"),
  ],
  guests: [
    { id: "g1", name: "Theo", plusOneOfId: "ines", carId: "car1", commute: null },
    { id: "g2", name: "Pat", plusOneOfId: null, carId: null, commute: "Lives next door" },
  ],
  cars: [car],
  transit: [transit("ines", "PICKUP"), transit("dev", "DROPOFF")],
  stops: [{ title: "Park" }, { title: "Diner" }] as HangoutDetail["stops"],
};

describe("whoCame", () => {
  it("lists members who went and all guests by name, shortening a bare email", () => {
    const came = whoCame(base);
    expect(came.members.map((m) => m.name)).toEqual(["Maya", "Dev", "Ines", "sam.r"]);
    expect(came.guests.map((g) => g.name)).toEqual(["Theo", "Pat"]);
  });
});

describe("ridersFor", () => {
  it("lists each car with who rode, and transit riders for that direction only", () => {
    const there = ridersFor(base, "PICKUP");
    expect(there.cars).toEqual([
      { id: "car1", index: 0, driver: "Maya", riders: ["Dev", "Theo"], route: null },
    ]);
    const started = { ...base, cars: [{ ...car, startAddress: "1 Elm St, Toronto" }] };
    expect(ridersFor(started, "PICKUP").cars[0].route).toEqual({ from: "1 Elm St", to: "Park" });
    expect(ridersFor(started, "DROPOFF").cars[0].route).toEqual({ from: "Diner", to: "1 Elm St" });
    expect(there.transit.map((t) => [t.name, t.index])).toEqual([["ines", 0]]);
    const home = ridersFor(base, "DROPOFF");
    expect(home.transit.map((t) => [t.name, t.index])).toEqual([["dev", 1]]);
  });

  it("keeps everyone with no car or transit, with their note", () => {
    expect(ridersFor(base, "PICKUP").others).toEqual([
      { id: "sam", name: "sam.r", note: null },
      { id: "g2", name: "Pat", note: "Lives next door" },
    ]);
    expect(ridersFor(base, "DROPOFF").others.map((o) => o.name)).toEqual(["Ines", "sam.r", "Pat"]);
  });
});

describe("ridersFor with guests travelling", () => {
  const host = {
    ...car,
    id: "car2",
    startAddress: "9 Venue Ave",
    driver: person("g9", "Host"),
    riders: [],
    pickups: [
      {
        ...person("g8", "Nadia"),
        pointKind: "COMMON" as const,
        viaUserId: null,
        commonLabel: "Elm",
        commonLat: 1,
        commonLon: 2,
      },
    ],
  };
  const detail = {
    ...base,
    guests: [
      { id: "g8", name: "Nadia", plusOneOfId: null, carId: null, commute: null },
      { id: "g9", name: "Host", plusOneOfId: null, carId: null, commute: null },
    ],
    cars: [host],
    transit: [],
    stops: [{ title: "Party", address: "9 Venue Ave" }] as HangoutDetail["stops"],
  };

  it("counts a guest driver and a guest pick-up, and drops a host's empty trip home", () => {
    const there = ridersFor(detail, "PICKUP");
    expect(there.cars).toMatchObject([{ driver: "Host", riders: ["Nadia"], route: null }]);
    expect(there.others.map((o) => o.name)).not.toContain("Host");
    expect(there.others.map((o) => o.name)).not.toContain("Nadia");
    expect(ridersFor(detail, "DROPOFF").cars).toEqual([]);
  });
});
