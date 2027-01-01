export interface GeocodedAddress {
  address: string;
  lat: number;
  lon: number;
}

interface SearchResult {
  type?: string;
  poi?: { name: string };
  address: { freeformAddress: string };
  position: { lat: number; lon: number };
}

// searches lean towards where the group lives (Montreal); an explicit city in the text still wins
const BIAS = "lat=45.50&lon=-73.57";

function toAddress({ poi, address, position }: SearchResult): GeocodedAddress {
  const text = address.freeformAddress;
  return { address: poi ? `${poi.name}, ${text}` : text, ...position };
}

/** TomTom fuzzy search in Canada (addresses and named places), or null when TomTom can't be used. */
async function search(query: string, params: string): Promise<SearchResult[] | null> {
  const key = process.env.TOMTOM_API_KEY;
  if (!key) return null;

  const url = `https://api.tomtom.com/search/2/search/${encodeURIComponent(query)}.json?${params}&key=${key}`;
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return null;
    const { results } = (await response.json()) as { results?: SearchResult[] };
    return results ?? [];
  } catch {
    return null;
  }
}

/** Matches for a half-typed address; empty when there are none or TomTom can't be used. */
export async function suggestAddresses(query: string): Promise<GeocodedAddress[]> {
  const results = await search(query, `typeahead=true&limit=5&countrySet=CA&${BIAS}`);
  // only offer what saving will accept: not a whole town or a street with no number
  const matches = (results ?? [])
    .filter((result) => !["Geography", "Street"].includes(result.type ?? ""))
    .map(toAddress);
  return [...new Map(matches.map((match) => [match.address, match])).values()];
}

const STREET_WORDS =
  /\b(rue|avenue|ave|av|boulevard|boul|blvd|bd|chemin|ch|street|road|rd|drive|dr|de|des|du|la|le|les|l|d)\b/g;

// words compared without accents or case, "Sainte" and "Saint" shortened the way TomTom may answer
const words = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\bsainte\b/g, "ste")
    .replace(/\bsaint\b/g, "st");

/**
 * False when the typed text names a street that the match is not on: fuzzy search will happily
 * answer with a neighbouring street, usually because the postal code points there.
 */
function sameStreet(typed: string, found: string) {
  // only text that reads as a street address; a named place is matched as TomTom sees it
  const street = words(typed.split(",")[0]).match(
    /^\s*(?:#?\d+[a-z]?\s+|(?=(?:rue|avenue|boulevard|boul|chemin)\b))(.+)$/
  )?.[1];
  if (!street) return true;
  const answer = words(found);
  return street
    .replace(/[a-z]\d[a-z]\s*\d[a-z]\d.*/, "")
    .replace(STREET_WORDS, " ")
    .split(/[^a-z0-9]+/)
    .filter(
      (word) => word.length > 1 && !/^(ouest|est|nord|sud|west|east|apt|app|unit)$/.test(word)
    )
    .filter((word) => !/^\d+$/.test(word))
    .every((word) => answer.includes(word));
}

/** Best TomTom fuzzy-search match in Canada (addresses and named places), "no-match", or null when TomTom can't be used (no key, 403/429, outage). */
export async function geocodeAddress(query: string): Promise<GeocodedAddress | "no-match" | null> {
  const results = await search(query, `limit=1&countrySet=CA&${BIAS}`);
  if (!results) return null;
  // a whole town or a street with no number is not somewhere to go
  if (!results[0] || ["Geography", "Street"].includes(results[0].type ?? "")) return "no-match";
  const match = toAddress(results[0]);
  return sameStreet(query, match.address) ? match : "no-match";
}

/**
 * Resolve a typed address for saving: null when it is unchanged from `previous`,
 * cleared fields for an empty one, and an error for anything that can't be put on the map, so
 * an address is never saved without its coordinates.
 */
export async function locateAddress(address: string | null, previous?: string | null) {
  if (!address) return { address: null, lat: null, lon: null };
  if (address === previous) return null;
  const match = await geocodeAddress(address);
  if (match === "no-match") return { error: "Couldn't find that address. Check it and try again." };
  if (!match) return { error: "Couldn't look up that address right now. Try again." };
  return { address: match.address, lat: match.lat, lon: match.lon };
}

export interface Point {
  lat: number;
  lon: number;
}

export interface Route {
  depart: string;
  arrive: string;
  /** Arrival at each waypoint, in the order the waypoints were given. */
  waypoints: string[];
  /** Road geometry as [lat, lon], simplified without losing turns, capped at MAX_PATH_POINTS. */
  path: [number, number][];
}

const MAX_PATH_POINTS = 4000;
// ~2 m: drops points on straight road but keeps every turn, so detours around one-way blocks survive.
const PATH_TOLERANCE = 0.00002;

function offLine(p: [number, number], a: [number, number], b: [number, number]) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Douglas-Peucker; thinning by index would cut the small loops a route makes around one-way blocks. */
function simplify(path: [number, number][], tolerance: number): [number, number][] {
  if (path.length < 3) return path;
  const keep = new Set([0, path.length - 1]);
  const pending: [number, number][] = [[0, path.length - 1]];
  while (pending.length > 0) {
    const [from, to] = pending.pop()!;
    let far = -1;
    let farDistance = tolerance;
    for (let i = from + 1; i < to; i++) {
      const distance = offLine(path[i], path[from], path[to]);
      if (distance > farDistance) [far, farDistance] = [i, distance];
    }
    if (far < 0) continue;
    keep.add(far);
    pending.push([from, far], [far, to]);
  }
  return path.filter((_, i) => keep.has(i));
}

function thin<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  return Array.from(
    { length: max },
    (_, i) => items[Math.round((i * (items.length - 1)) / (max - 1))]
  );
}

export interface RouteLeg {
  /** Drive time to the next point, in whole minutes, rounded up. */
  minutes: number;
  path: [number, number][];
}

function legPath(points: { latitude: number; longitude: number }[]) {
  return thin(
    simplify(
      points.map((p): [number, number] => [p.latitude, p.longitude]),
      PATH_TOLERANCE
    ),
    MAX_PATH_POINTS
  );
}

/** TomTom caps requests per second and a recompute sends them back to back, so wait out a 429. */
async function fetchRoute(url: string) {
  let response = await fetch(url, { cache: "no-store" });
  for (const wait of [500, 1500, 3000]) {
    if (response.status !== 429) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    response = await fetch(url, { cache: "no-store" });
  }
  return response;
}

/** One leg per consecutive pair of points, in the given order (never reordered), leaving at `departAt`. */
export async function routeLegs(
  points: Point[],
  departAt: Date
): Promise<RouteLeg[] | { error: string }> {
  const key = process.env.TOMTOM_API_KEY;
  if (!key) return { error: "Routing isn't set up" };

  const stops = points.map((p) => `${p.lat},${p.lon}`).join(":");
  const url = `https://api.tomtom.com/routing/1/calculateRoute/${stops}/json?departAt=${departAt.toISOString()}&traffic=true&key=${key}`;
  try {
    const response = await fetchRoute(url);
    if (!response.ok) return { error: `Routing failed (${response.status})` };
    const { routes } = (await response.json()) as {
      routes: {
        legs: {
          summary: { travelTimeInSeconds: number };
          points: { latitude: number; longitude: number }[];
        }[];
      }[];
    };
    return routes[0].legs.map((leg) => ({
      minutes: Math.ceil(leg.summary.travelTimeInSeconds / 60),
      path: legPath(leg.points),
    }));
  } catch {
    return { error: "Routing failed" };
  }
}

/** One car trip with the best waypoint order, live traffic, and either an arrival or departure time. */
export async function routeVia(
  origin: Point,
  waypoints: Point[],
  destination: Point,
  time: { arriveAt: Date } | { departAt: Date }
): Promise<Route | { error: string }> {
  const key = process.env.TOMTOM_API_KEY;
  if (!key) return { error: "Routing isn't set up" };

  const points = [origin, ...waypoints, destination].map((p) => `${p.lat},${p.lon}`).join(":");
  const when =
    "arriveAt" in time
      ? `arriveAt=${time.arriveAt.toISOString()}`
      : `departAt=${time.departAt.toISOString()}`;
  const url = `https://api.tomtom.com/routing/1/calculateRoute/${points}/json?${when}&traffic=true&computeBestOrder=${waypoints.length > 1}&key=${key}`;
  try {
    const response = await fetchRoute(url);
    if (!response.ok) return { error: `Routing failed (${response.status})` };
    const { routes, optimizedWaypoints } = (await response.json()) as {
      routes: {
        summary: { departureTime: string; arrivalTime: string };
        legs: {
          summary: { arrivalTime: string };
          points: { latitude: number; longitude: number }[];
        }[];
      }[];
      optimizedWaypoints?: { providedIndex: number; optimizedIndex: number }[];
    };
    const [route] = routes;
    const legOf = (index: number) =>
      optimizedWaypoints?.find((w) => w.providedIndex === index)?.optimizedIndex ?? index;
    return {
      depart: route.summary.departureTime,
      arrive: route.summary.arrivalTime,
      waypoints: waypoints.map((_, index) => route.legs[legOf(index)].summary.arrivalTime),
      path: legPath(route.legs.flatMap((leg) => leg.points)),
    };
  } catch {
    return { error: "Routing failed" };
  }
}
