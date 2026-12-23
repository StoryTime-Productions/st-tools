import { describe, expect, it } from "vitest";
import type { HangoutCarItem, HangoutDetail, HangoutTransitItem } from "@/lib/hangouts";
import { whoCame } from "@/lib/who-came";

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
const car = (over: Partial<HangoutCarItem> = {}): HangoutCarItem => ({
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
  riders: [],
  pickups: [],
  dropoffs: [],
  ...over,
});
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
    attendee("ines", "Ines", "GOING", "Walked there"),
    attendee("zed", "Zed", "NOT_GOING"),
  ],
  guests: [
    { id: "g1", name: "Theo", plusOneOfId: "ines", carId: "car1", commute: null },
    { id: "g2", name: "Sam", plusOneOfId: "dev", carId: null, commute: null },
    { id: "g3", name: "Pat", plusOneOfId: null, carId: null, commute: "Walked there" },
  ],
  cars: [car({ riders: [{ ...person("dev", "Dev"), atCommonPoint: false }] })],
  transit: [transit("dev", "DROPOFF"), transit("ines", "PICKUP")],
};

describe("whoCame", () => {
  it("lists only members who went, and counts members and guests", () => {
    const came = whoCame(base);
    expect(came.rows.map((row) => row.name)).toEqual(["Maya", "Dev", "Ines"]);
    expect(came.headcount).toEqual({ members: 3, guests: 3 });
  });

  it("shows the driver with who rode along, guests included", () => {
    const [maya] = whoCame(base).rows;
    expect(maya.drove).toBe(true);
    expect(maya.there).toEqual({ kind: "drove", passengers: ["Dev", "Theo"] });
  });

  it("shows a rider with their driver, and a transit leg from the stored row", () => {
    const [, dev] = whoCame(base).rows;
    expect(dev.there).toEqual({ kind: "rode", driver: "Maya" });
    expect(dev.back).toMatchObject({ kind: "transit", row: { direction: "DROPOFF" } });
  });

  it("says none when nothing was recorded, and keeps the note", () => {
    const ines = whoCame(base).rows[2];
    expect(ines.there).toMatchObject({ kind: "transit" });
    expect(ines.back).toEqual({ kind: "none" });
    expect(ines.note).toBe("Walked there");
  });

  it("puts each guest under the member who brought them, with the car they rode in", () => {
    const { rows, otherGuests } = whoCame(base);
    expect(rows[2].guests).toEqual([{ id: "g1", name: "Theo", rodeWith: "Maya", note: null }]);
    expect(rows[1].guests).toEqual([{ id: "g2", name: "Sam", rodeWith: null, note: null }]);
    expect(otherGuests).toEqual([{ id: "g3", name: "Pat", rodeWith: null, note: "Walked there" }]);
  });

  it("lists a guest whose member did not go among the others", () => {
    const { otherGuests } = whoCame({
      ...base,
      guests: [{ id: "g4", name: "Kit", plusOneOfId: "zed", carId: null, commute: null }],
    });
    expect(otherGuests).toEqual([{ id: "g4", name: "Kit", rodeWith: null, note: null }]);
  });
});
