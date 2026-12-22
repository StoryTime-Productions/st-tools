import {
  otpQuery,
  planUber,
  UBER,
  type TransitLeg,
  type TransitPlan,
  decodePolyline,
} from "@/lib/otp";
import type { Problem } from "@/lib/api-people";
import type { Point } from "@/lib/tomtom";

// Turns "took the Orange line from Berri-UQAM to Plamondon, then the 160" into a stored transit
// route: stations and stops are recognised against the real STM, REM and exo data in OTP, each
// leg gets its real path and duration from OTP, and walks between them are added. The result has
// the same shape as a planned trip, so the hangout card and the map show it unchanged.

export type LegMode = "walk" | "bus" | "metro" | "train" | "rem" | "uber";
/** The modes that run between recognised stops (an Uber runs between two places). */
type StopMode = Exclude<LegMode, "walk" | "uber">;

export interface LegInput {
  mode: LegMode;
  /** "Orange", "2", "80", "REM", "Candiac"; needed for bus, metro and train. An Uber has no line. */
  line?: string;
  /** A station or stop; for an Uber, an address or place (defaults: where the previous leg ended, and the commute's end). */
  from?: string;
  to?: string;
  /** Overrides the time OTP gives for this leg. */
  minutes?: number;
}

const OTP_MODE = { bus: "BUS", metro: "SUBWAY", train: "RAIL", rem: "TRAM" } as const;
const KIND_LABEL = {
  bus: "bus stop",
  metro: "metro station",
  train: "train station",
  rem: "REM station",
};

interface RouteInfo {
  shortName: string | null;
  longName: string;
  mode: string;
  agency: { name: string } | null;
}

export interface TransitStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  mode: string | null;
  routes: RouteInfo[];
}

const STOPS_QUERY = `{ stops { gtfsId name lat lon vehicleMode routes { shortName longName mode agency { name } } } }`;
const STOPS_TTL_MS = 6 * 60 * 60 * 1000;

let cache: { at: number; stops: TransitStop[] } | null = null;

/** Every stop OTP knows (about 9,000, 3 MB), kept for six hours; matching is done here so accents and spelling do not matter. */
export async function loadStops(now = Date.now()): Promise<TransitStop[] | { error: string }> {
  if (cache && now - cache.at < STOPS_TTL_MS) return cache.stops;
  const result = await otpQuery<{
    stops: {
      gtfsId: string;
      name: string;
      lat: number;
      lon: number;
      vehicleMode: string | null;
      routes: RouteInfo[] | null;
    }[];
  }>(STOPS_QUERY, {}, 30_000);
  if ("error" in result) return result;
  const stops = result.data.stops.map((stop) => ({
    id: stop.gtfsId,
    name: stop.name,
    lat: stop.lat,
    lon: stop.lon,
    mode: stop.vehicleMode,
    routes: stop.routes ?? [],
  }));
  cache = { at: now, stops };
  return stops;
}

export function clearStopCache() {
  cache = null;
}

/** Lower case, no accents, "&" / "and" / "at" read as a separator, anything else becomes a space. */
export const norm = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/&|\b(and|at|et)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const FILLER = new Set(["station", "gare", "stop", "arret", "quai"]);
const tokens = (text: string) =>
  norm(text)
    .split(" ")
    .filter((token) => token && !FILLER.has(token));

const COLOURS: Record<string, string> = {
  green: "1",
  vert: "1",
  verte: "1",
  orange: "2",
  yellow: "4",
  jaune: "4",
  blue: "5",
  bleu: "5",
  bleue: "5",
};

export function lineMatches(route: RouteInfo, wanted: string) {
  const w = norm(wanted)
    .replace(/\b(line|ligne|bus|route|metro|train|rem)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!w) return norm(wanted) === "rem" && route.mode === "TRAM";
  const short = norm(route.shortName ?? "");
  if (COLOURS[w]) return route.mode === "SUBWAY" && short === COLOURS[w];
  return short === w || (w.length > 2 && norm(route.longName).includes(w));
}

const METRES_PER_DEGREE = 111_320;

export function metres(a: Point, b: Point) {
  const dy = (a.lat - b.lat) * METRES_PER_DEGREE;
  const dx = (a.lon - b.lon) * METRES_PER_DEGREE * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

const distinct = (names: string[]) => [...new Set(names)];

/**
 * The one stop a leg means: a stop of the right kind, on the named line, whose name holds every
 * word given. Two different names are a problem listing them; the same name on both sides of a
 * street is the same stop, so the one nearest `near` is taken.
 */
export function pickStop(
  all: TransitStop[],
  leg: { mode: StopMode; line?: string; name: string },
  near: Point | null,
  path: string
): TransitStop | Problem {
  const label = KIND_LABEL[leg.mode];
  const inKind = all.filter((stop) => stop.mode === OTP_MODE[leg.mode]);
  const onLine = leg.line
    ? inKind.filter((stop) => stop.routes.some((route) => lineMatches(route, leg.line!)))
    : inKind;
  if (leg.line && onLine.length === 0) {
    return { path, message: `No ${leg.mode} line "${leg.line}" found` };
  }

  const words = tokens(leg.name);
  const named = onLine.filter((stop) => {
    const have = tokens(stop.name);
    return words.length > 0 && words.every((word) => have.some((token) => token.startsWith(word)));
  });
  const exact = named.filter((stop) => tokens(stop.name).join(" ") === words.join(" "));
  const hits = exact.length ? exact : named;

  const names = distinct(hits.map((stop) => stop.name));
  if (hits.length === 0 || names.length > 1) {
    const first = words[0] ?? "";
    const close = names.length
      ? names
      : distinct(
          onLine
            .filter((stop) =>
              tokens(stop.name).some((token) => token.startsWith(first.slice(0, 3)))
            )
            .map((stop) => stop.name)
        );
    return {
      path,
      message:
        names.length > 1
          ? `More than one ${label} matches "${leg.name}"`
          : `No ${label} "${leg.name}"${leg.line ? ` on ${leg.line}` : ""}`,
      candidates: close.slice(0, 8),
    };
  }
  return near ? hits.reduce((a, b) => (metres(near, b) < metres(near, a) ? b : a)) : hits[0];
}

interface PlanLeg {
  mode: string;
  duration: number;
  from: { name: string; lat: number; lon: number };
  to: { name: string; lat: number; lon: number };
  route: { shortName: string | null; longName: string } | null;
  agency: { name: string } | null;
  legGeometry: { points: string };
}

const PLAN_QUERY = `query($from: InputCoordinates!, $to: InputCoordinates!, $date: String!, $time: String!, $modes: [TransportMode!]) {
  plan(from: $from, to: $to, date: $date, time: $time, arriveBy: false, transportModes: $modes) {
    itineraries { duration legs { mode duration from { name lat lon } to { name lat lon } agency { name } route { shortName longName } legGeometry { points } } }
  }
}`;

/** A weekday at noon, Toronto: OTP only needs a date it has service for, since only the geometry is kept. */
export function sampleWhen(now = new Date()) {
  const day = new Date(now.getTime() + 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  return { date: day.toISOString().slice(0, 10), time: "12:00" };
}

async function plan(from: Point, to: Point, modes: { mode: string }[]) {
  const result = await otpQuery<{
    plan: { itineraries: { duration: number; legs: PlanLeg[] }[] } | null;
  }>(PLAN_QUERY, {
    from: { lat: from.lat, lon: from.lon },
    to: { lat: to.lat, lon: to.lon },
    ...sampleWhen(),
    modes,
  });
  return "error" in result ? [] : (result.data.plan?.itineraries ?? []);
}

const straight = (a: Point, b: Point): [number, number][] => [
  [a.lat, a.lon],
  [b.lat, b.lon],
];

const WALK_METRES_PER_MINUTE = 80;

export interface BuiltLeg {
  leg: TransitLeg;
  minutes: number;
}

/** A walk between two points: OTP's path and time, or a straight line at walking pace. */
export async function walkLeg(
  from: { name: string } & Point,
  to: { name: string } & Point
): Promise<BuiltLeg> {
  const [best] = await plan(from, to, [{ mode: "WALK" }]);
  const walked = best?.legs.find((leg) => leg.mode === "WALK");
  if (walked) {
    return {
      leg: { mode: "WALK", from, to, path: decodePolyline(walked.legGeometry.points) },
      minutes: Math.max(1, Math.round(walked.duration / 60)),
    };
  }
  return {
    leg: { mode: "WALK", from, to, path: straight(from, to), approximate: true },
    minutes: Math.max(1, Math.round(metres(from, to) / WALK_METRES_PER_MINUTE)),
  };
}

const NEAR_STOP_M = 300;

/** The ride between two recognised stops: the path and time of the matching leg of an OTP trip, else a flagged straight line. */
export async function rideLeg(
  mode: StopMode,
  line: string | undefined,
  from: TransitStop,
  to: TransitStop
): Promise<BuiltLeg & { agency?: string }> {
  const itineraries = await plan(from, to, [{ mode: "TRANSIT" }, { mode: "WALK" }]);
  for (const itinerary of itineraries) {
    const ride = itinerary.legs.find(
      (candidate) =>
        candidate.mode === OTP_MODE[mode] &&
        (!line ||
          (candidate.route !== null &&
            lineMatches(
              { ...candidate.route, mode: candidate.mode, agency: candidate.agency },
              line
            ))) &&
        metres(candidate.from, from) < NEAR_STOP_M &&
        metres(candidate.to, to) < NEAR_STOP_M
    );
    if (ride) {
      return {
        leg: {
          mode: ride.mode,
          ...(ride.agency && { agency: ride.agency.name }),
          ...(ride.route && { line: ride.route.shortName ?? ride.route.longName }),
          from: { name: from.name, lat: from.lat, lon: from.lon },
          to: { name: to.name, lat: to.lat, lon: to.lon },
          path: decodePolyline(ride.legGeometry.points),
        },
        minutes: Math.max(1, Math.round(ride.duration / 60)),
      };
    }
  }
  const route = from.routes.find((candidate) => !line || lineMatches(candidate, line));
  return {
    leg: {
      mode: OTP_MODE[mode],
      ...(route?.agency && { agency: route.agency.name }),
      ...(route && { line: route.shortName ?? route.longName }),
      from: { name: from.name, lat: from.lat, lon: from.lon },
      to: { name: to.name, lat: to.lat, lon: to.lon },
      path: straight(from, to),
      approximate: true,
    },
    // Unknown without OTP; the caller needs a `minutes` for the leg or the trip.
    minutes: 0,
  };
}

/** An Uber between two places: OTP's drive path and time, or a flagged straight line that needs `minutes`. */
export async function uberLeg(
  from: { name: string } & Point,
  to: { name: string } & Point,
  leftAt: Date
): Promise<BuiltLeg> {
  const driven = await planUber({ from, to, departAt: leftAt });
  if (!("error" in driven) && driven.legs.length > 0) {
    return {
      leg: {
        ...driven.legs[0],
        ...UBER,
        from: { name: from.name, lat: from.lat, lon: from.lon },
        to: { name: to.name, lat: to.lat, lon: to.lon },
      },
      minutes: Math.max(1, driven.minutes),
    };
  }
  return {
    leg: { mode: "CAR", ...UBER, from, to, path: straight(from, to), approximate: true },
    minutes: 0,
  };
}

export interface CommuteInput {
  direction: "there" | "back";
  legs: LegInput[];
  /** Total door-to-door minutes, when known. */
  minutes?: number;
  /** When they set off, as a UTC instant. */
  leftAt: Date;
}

export interface CommuteEnds {
  origin: ({ name: string } & Point) | null;
  destination: ({ name: string } & Point) | null;
}

export type BuiltCommute =
  | { plan: TransitPlan; approximate: boolean; steps: string[]; warnings: string[] }
  | { problems: Problem[] };

const GAP_M = 60;
/** A walk longer than this is not invented: the start, end or transfer was probably not on foot. */
export const MAX_WALK_M = 2500;

/**
 * Recognises every stop of the commute, adds the walks between them (and from the start and to the
 * end when those are known) and returns the stored plan, or what could not be matched.
 */
export async function buildCommute(
  input: CommuteInput,
  ends: CommuteEnds,
  path: string,
  stops: TransitStop[],
  /** Turns an address typed for an Uber leg into a point, or null when it cannot be found. */
  locate: (text: string) => Promise<({ name: string } & Point) | null> = async () => null
): Promise<BuiltCommute> {
  const problems: Problem[] = [];
  type Place = { name: string } & Point;
  const rides: {
    index: number;
    mode: Exclude<LegMode, "walk">;
    line?: string;
    from: Place | TransitStop;
    to: Place | TransitStop;
    minutes?: number;
  }[] = [];

  let near: Place | null = ends.origin;
  const lastRide = input.legs.reduce(
    (last, leg, index) => (leg.mode === "walk" ? last : index),
    -1
  );
  for (const [index, leg] of input.legs.entries()) {
    if (leg.mode === "walk") continue;
    const at = `${path}.legs[${index}]`;
    if (leg.mode === "uber") {
      const from = leg.from ? await locate(leg.from) : near;
      const to = leg.to ? await locate(leg.to) : index === lastRide ? ends.destination : null;
      if (!from) {
        problems.push({
          path: `${at}.from`,
          message: leg.from ? `Could not find "${leg.from}"` : "An Uber leg needs from here",
        });
        continue;
      }
      if (!to) {
        problems.push({
          path: `${at}.to`,
          message: leg.to ? `Could not find "${leg.to}"` : "An Uber leg needs to here",
        });
        continue;
      }
      rides.push({ index, mode: "uber", from, to, minutes: leg.minutes });
      near = to;
      continue;
    }
    const from = pickStop(
      stops,
      { mode: leg.mode, line: leg.line, name: leg.from ?? "" },
      near,
      `${at}.from`
    );
    if (!("id" in from)) {
      problems.push(from);
      continue;
    }
    const to = pickStop(
      stops,
      { mode: leg.mode, line: leg.line, name: leg.to ?? "" },
      from,
      `${at}.to`
    );
    if (!("id" in to)) {
      problems.push(to);
      continue;
    }
    rides.push({ index, mode: leg.mode, line: leg.line, from, to, minutes: leg.minutes });
    near = to;
  }
  if (problems.length) return { problems };

  const built: BuiltLeg[] = [];
  const steps: string[] = [];
  const warnings: string[] = [];
  const addWalk = async (from: { name: string } & Point, to: { name: string } & Point) => {
    const apart = metres(from, to);
    if (apart <= GAP_M) return;
    if (apart > MAX_WALK_M) {
      warnings.push(
        `Left out the walk from ${from.name} to ${to.name}: ${(apart / 1000).toFixed(1)} km apart, so it was not on foot`
      );
      return;
    }
    const walk = await walkLeg(from, to);
    built.push(walk);
    steps.push(`Walk ${walk.minutes} min to ${to.name}`);
  };

  let cursor: ({ name: string } & Point) | null = ends.origin;
  if (rides.length === 0) {
    if (!ends.origin || !ends.destination) {
      return { problems: [{ path, message: "A walk-only commute needs both from and to" }] };
    }
    if (metres(ends.origin, ends.destination) > MAX_WALK_M) {
      return {
        problems: [
          { path, message: "Too far apart to be a walk; add the bus, metro or train legs" },
        ],
      };
    }
    await addWalk(ends.origin, ends.destination);
  }
  for (const ride of rides) {
    if (cursor) await addWalk(cursor, ride.from);
    const made =
      ride.mode === "uber"
        ? await uberLeg(ride.from, ride.to, input.leftAt)
        : await rideLeg(ride.mode, ride.line, ride.from as TransitStop, ride.to as TransitStop);
    const minutes = ride.minutes ?? made.minutes;
    if (minutes === 0 && input.minutes === undefined) {
      problems.push({
        path: `${path}.legs[${ride.index}]`,
        message: "OTP could not time this leg; give minutes for it or for the whole commute",
      });
    }
    built.push({ ...made, minutes });
    steps.push(
      `${[...new Set([made.leg.agency && made.leg.agency.includes("transport de Montr") ? "STM" : made.leg.agency, made.leg.line].filter(Boolean))].join(" ")}: ${ride.from.name} to ${ride.to.name}${minutes ? ` (${minutes} min)` : ""}`
    );
    cursor = { name: ride.to.name, lat: ride.to.lat, lon: ride.to.lon };
  }
  if (rides.length && cursor && ends.destination) await addWalk(cursor, ends.destination);
  if (problems.length) return { problems };

  const summed = built.reduce((total, item) => total + item.minutes, 0);
  const minutes = input.minutes ?? summed;
  const start = input.leftAt;
  return {
    plan: {
      start: start.toISOString(),
      end: new Date(start.getTime() + minutes * 60_000).toISOString(),
      minutes,
      legs: built.map((item) => item.leg),
    },
    approximate: built.some((item) => item.leg.approximate),
    steps,
    warnings,
  };
}
