import type { CarPassenger, HangoutCarItem, HangoutTransitItem } from "@/lib/hangouts";
import type { CarSchedule, StopRoute } from "@/lib/routes";
import { badgeText, legBadge } from "@/lib/transit-badges";

export type LatLon = [number, number];

export interface MapStop {
  title: string;
  lat: number | null;
  lon: number | null;
  /** Already formatted for the popup. */
  time: string;
}

interface MapPerson {
  name: string;
  homeLat: number | null;
  homeLon: number | null;
}

/** Where one passenger is met, already resolved to coordinates (null when it isn't on the map). */
export interface MapPassenger {
  name: string;
  position: LatLon | null;
  kind: "home" | "common";
}

export interface MapCar {
  id: string;
  startLat: number | null;
  startLon: number | null;
  schedule: CarSchedule | null;
  driver: MapPerson;
  pickups: MapPassenger[];
  dropoffs: MapPassenger[];
}

/** One leg of a planned transit trip; `label` is what the hover shows, `walk` legs are drawn dashed. */
export interface MapTransitLeg {
  label: string;
  walk: boolean;
  path: LatLon[];
}

/**
 * Someone travelling by public transit; `trip` says which phase their start pin and lines belong to.
 * `legs` is empty when no route is stored or it could not be planned (the trip planner links cover that).
 */
export interface MapTransit {
  userId: string;
  name: string;
  trip: "there" | "back";
  position: LatLon;
  color: string;
  legs: MapTransitLeg[];
}

/** Links shown for a transit rider whose route isn't drawn. */
export const TRIP_PLANNERS = [
  { label: "STM", url: "https://www.stm.info/en" },
  { label: "exo", url: "https://exo.quebec/en" },
];

export type Trip = "there" | "back";

/**
 * Direction arrows spaced evenly by distance along a path; `bearing` is degrees clockwise from north.
 * `minGap` (in degrees, about 111 km each) drops arrows from a short path so they never overlap.
 */
export function arrowsAlong(path: LatLon[], count = 4, minGap = 0) {
  const km = (a: LatLon, b: LatLon) =>
    Math.hypot((b[1] - a[1]) * Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180)), b[0] - a[0]);
  const lengths = path.slice(1).map((point, i) => km(path[i], point));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) return [];
  const shown = minGap > 0 ? Math.min(count, Math.floor(total / minGap)) : count;
  return Array.from({ length: shown }, (_, n) => {
    let left = (total * (n + 1)) / (shown + 1);
    let i = 0;
    while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
    const [from, to] = [path[i], path[i + 1]];
    const t = lengths[i] === 0 ? 0 : left / lengths[i];
    const east = (to[1] - from[1]) * Math.cos(((from[0] + to[0]) / 2) * (Math.PI / 180));
    return {
      position: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as LatLon,
      bearing: (Math.atan2(east, to[0] - from[0]) * 180) / Math.PI,
    };
  });
}

export const CAR_COLORS = ["#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2"];

/** Distinct from the car colours so a rider's line is never mistaken for a car's. */
export const TRANSIT_COLORS = ["#be185d", "#a16207", "#4d7c0f", "#475569", "#7c2d12", "#1e3a8a"];

const at = (lat: number | null, lon: number | null): LatLon | null =>
  lat === null || lon === null ? null : [lat, lon];

/** A car as the map needs it; `homeOf` finds another rider's home for "another rider's home" points. */
export function toMapCar(car: HangoutCarItem, homeOf: (userId: string) => LatLon | null): MapCar {
  const resolve = (passenger: CarPassenger): MapPassenger => ({
    name: passenger.name,
    kind: passenger.pointKind === "COMMON" ? "common" : "home",
    position:
      passenger.pointKind === "COMMON"
        ? at(passenger.commonLat, passenger.commonLon)
        : passenger.pointKind === "RIDER_HOME"
          ? passenger.viaUserId
            ? homeOf(passenger.viaUserId)
            : null
          : at(passenger.homeLat, passenger.homeLon),
  });
  return {
    id: car.id,
    startLat: car.startLat,
    startLon: car.startLon,
    schedule: car.schedule,
    driver: { name: car.driver.name, homeLat: car.driver.homeLat, homeLon: car.driver.homeLon },
    pickups: car.pickups.map(resolve),
    dropoffs: car.dropoffs.map(resolve),
  };
}

/** Leg label for the hover: "Eve · Orange line", "Eve · Bus 160", "Eve · Uber" or "Eve · walk". */
function legLabel(name: string, leg: { mode: string; agency?: string; line?: string }) {
  const text = badgeText(legBadge(leg));
  return `${name} · ${leg.mode === "WALK" ? text.toLowerCase() : text}`;
}

/** Each rider keeps one colour for both of their trips. */
export function toMapTransit(rows: HangoutTransitItem[]): MapTransit[] {
  const order = [...new Set(rows.map((row) => row.userId))];
  return rows.map((row) => ({
    userId: row.userId,
    name: row.name,
    trip: row.direction === "PICKUP" ? "there" : "back",
    position: [row.startLat, row.startLon],
    color: TRANSIT_COLORS[order.indexOf(row.userId) % TRANSIT_COLORS.length],
    legs:
      row.route && !("error" in row.route)
        ? row.route.legs.map((leg) => ({
            label: legLabel(row.name, leg),
            walk: leg.mode === "WALK",
            path: leg.path,
          }))
        : [],
  }));
}

/** Everything the commute map draws, from stored data only (no routing calls). */
export function buildCommuteMap(
  stops: MapStop[],
  cars: MapCar[],
  stopRoute: StopRoute | null = null,
  transit: MapTransit[] = []
) {
  const markers = stops.flatMap((stop, index) => {
    const position = at(stop.lat, stop.lon);
    return position ? [{ number: index + 1, title: stop.title, time: stop.time, position }] : [];
  });
  const stopPoints = markers.map((marker) => marker.position);
  const notOnMap = stops.filter((stop) => !at(stop.lat, stop.lon)).map((stop) => stop.title);

  // A stored route only counts while it was routed through exactly the stops now located (AC 9).
  const current =
    stopRoute !== null &&
    stopRoute.points.length === stopPoints.length &&
    stopRoute.points.every(
      (point, i) => point[0] === stopPoints[i][0] && point[1] === stopPoints[i][1]
    );
  const between =
    stopPoints.length < 2
      ? null
      : { legs: current ? stopRoute.legs : [], dashed: !current, guide: stopPoints };

  return {
    markers,
    notOnMap,
    between,
    transit,
    /** Offered when a transit rider has no drawn route (AC 4, AC 8). */
    planners: transit.some((rider) => rider.legs.length === 0) ? TRIP_PLANNERS : [],
    cars: cars.map((car, index) => {
      // One pin per distinct place and phase; people who share a place share a pin.
      const pins = (["there", "back"] as const).flatMap((trip) => {
        const places = new Map<
          string,
          { names: string[]; position: LatLon; kind: "home" | "common" }
        >();
        for (const { name, position, kind } of trip === "there" ? car.pickups : car.dropoffs) {
          if (!position) continue;
          const key = `${position[0]},${position[1]}`;
          const place = places.get(key);
          if (place) place.names.push(name);
          else places.set(key, { names: [name], position, kind });
        }
        return [...places.values()].map(({ names, position, kind }) => ({
          trip: trip as Trip,
          name: names.join(", "),
          position,
          kind,
        }));
      });
      const roads: { trip: Trip; path: LatLon[] }[] =
        car.schedule && !("error" in car.schedule) && !car.schedule.manual
          ? [
              { trip: "there" as const, path: car.schedule.there?.path },
              { trip: "back" as const, path: car.schedule.back?.path },
            ].flatMap(({ trip, path }) => (path?.length ? [{ trip, path }] : []))
          : [];
      const origin = at(car.startLat, car.startLon) ?? at(car.driver.homeLat, car.driver.homeLon);
      // A car that starts nowhere draws nothing, so a line never implies a route that was not computed.
      const needsStart = origin === null;
      const dashed = roads.length === 0;
      const points = (list: MapPassenger[]) =>
        list.map((p) => p.position).filter((point): point is LatLon => point !== null);
      // Guide lines per phase: out to the first stop, and from the last stop back home (AC 8).
      // A phase with nobody on its list has no line at all (AC 9).
      const guides: { trip: Trip; path: LatLon[] }[] = [
        {
          trip: "there" as const,
          list: car.pickups,
          path: [origin, ...points(car.pickups), ...stopPoints.slice(0, 1)],
        },
        {
          trip: "back" as const,
          list: car.dropoffs,
          path: [...stopPoints.slice(-1), ...points(car.dropoffs), origin],
        },
      ].flatMap(({ trip, list, path }) => {
        const drawable = path.filter((point): point is LatLon => point !== null);
        return list.length > 0 && drawable.length > 1 && (trip === "there" || stopPoints.length > 0)
          ? [{ trip, path: drawable }]
          : [];
      });
      // a host who drives nobody home goes nowhere: a line under ~100 m is no trip to draw
      const drawn = (needsStart ? [] : dashed ? guides : roads).filter(({ path }) =>
        path.some(
          ([lat, lon]) => Math.abs(lat - path[0][0]) > 0.001 || Math.abs(lon - path[0][1]) > 0.001
        )
      );
      return {
        id: car.id,
        color: CAR_COLORS[index % CAR_COLORS.length],
        driver: car.driver.name,
        dashed,
        needsStart,
        pins,
        lines: drawn.map((line) => line.path),
        /** Which phase each of `lines` belongs to: "there" is Getting there, "back" is Getting home. */
        trips: drawn.map((line) => line.trip),
      };
    }),
  };
}

/**
 * A line drawn in screen pixels, moved `px` to the right of its direction of travel, so routes that
 * share a road sit side by side. Travelling opposite ways, two lines move to opposite sides.
 */
export function offsetPath(points: { x: number; y: number }[], px: number) {
  if (px === 0) return points;
  // the unit normal on the right of each segment (screen y grows downwards)
  const normals = points.slice(1).map((to, i) => {
    const [dx, dy] = [to.x - points[i].x, to.y - points[i].y];
    const length = Math.hypot(dx, dy);
    return length === 0 ? null : { x: -dy / length, y: dx / length };
  });
  return points.map((point, i) => {
    const before = normals.slice(0, i).findLast((n) => n !== null) ?? null;
    const after = normals.slice(i).find((n) => n !== null) ?? null;
    const x = (before?.x ?? 0) + (after?.x ?? 0);
    const y = (before?.y ?? 0) + (after?.y ?? 0);
    const length = Math.hypot(x, y);
    // at a hairpin the two normals cancel out; keep to one side of it
    const normal = length < 0.001 ? (after ?? before) : { x: x / length, y: y / length };
    return normal ? { x: point.x + normal.x * px, y: point.y + normal.y * px } : point;
  });
}
