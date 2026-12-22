import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TransitStop } from "@/lib/transit-resolve";

const STM = { name: "Société de transport de Montréal" };
const orange = { shortName: "2", longName: "Ligne 2 - Orange", mode: "SUBWAY", agency: STM };
const green = { shortName: "1", longName: "Ligne 1 - Verte", mode: "SUBWAY", agency: STM };
const bus80 = { shortName: "80", longName: "Du Parc", mode: "BUS", agency: STM };
const bus12 = { shortName: "12", longName: "Île-des-Soeurs", mode: "BUS", agency: STM };
const bus160 = { shortName: "160", longName: "Barclay", mode: "BUS", agency: STM };
const rem = {
  shortName: "A1",
  longName: "Bois-Franc / A1 - Brossard",
  mode: "TRAM",
  agency: { name: "Réseau express métropolitain" },
};

const stop = (
  id: string,
  name: string,
  lat: number,
  lon: number,
  mode: string,
  routes: unknown[]
) => ({ id, name, lat, lon, mode, routes }) as TransitStop;

const STOPS = [
  stop("berri-o", "Station Berri-UQAM", 45.5155, -73.5614, "SUBWAY", [orange]),
  stop("berri-g", "Station Berri-UQAM", 45.5156, -73.5615, "SUBWAY", [green]),
  stop("plamondon", "Station Plamondon", 45.4944, -73.6408, "SUBWAY", [orange]),
  stop("cote-vertu", "Station Côte-Vertu", 45.5139, -73.6836, "SUBWAY", [orange]),
  stop("cote-sainte", "Station Côte-Sainte-Catherine", 45.4929, -73.6285, "SUBWAY", [orange]),
  stop("parc-a", "du Parc / Laurier", 45.5237, -73.5897, "BUS", [bus80]),
  stop("parc-b", "du Parc / Laurier", 45.5238, -73.5898, "BUS", [bus80]),
  stop("parc-c", "du Parc / Bernard", 45.5217, -73.5918, "BUS", [bus80]),
  stop("pl-trans", "Plamondon / Trans Island", 45.4914, -73.6451, "BUS", [bus160]),
  stop("pl-dec", "Plamondon / Décarie", 45.4906, -73.6455, "BUS", [bus160]),
  stop("ids", "Île-des-Soeurs / Galt", 45.4731, -73.5439, "BUS", [bus12]),
  stop("brossard", "Station Brossard - Quai 1", 45.4668, -73.4719, "TRAM", [rem]),
];

const otp = vi.hoisted(() => ({ otpQuery: vi.fn(), planUber: vi.fn() }));
vi.mock("@/lib/otp", async () => ({
  ...(await vi.importActual<typeof import("@/lib/otp")>("@/lib/otp")),
  otpQuery: otp.otpQuery,
  planUber: otp.planUber,
}));

async function load() {
  return import("@/lib/transit-resolve");
}

describe("recognising lines and names", () => {
  it("reads accents, case and & / and / at alike", async () => {
    const { norm } = await load();

    expect(norm("Côte-Vertu")).toBe("cote vertu");
    expect(norm("Plamondon & Décarie")).toBe(norm("plamondon at decarie"));
    expect(norm("  Du   Parc ")).toBe("du parc");
  });

  it("matches a metro line by colour, number or full name, in either language", async () => {
    const { lineMatches } = await load();

    for (const said of ["Orange", "orange line", "Ligne 2", "2", "ligne orange"]) {
      expect(lineMatches(orange, said), said).toBe(true);
    }
    expect(lineMatches(orange, "Green")).toBe(false);
    expect(lineMatches(green, "verte")).toBe(true);
    // a bus 12 is not the metro's line 2, and 2 is not 12
    expect(lineMatches(bus12, "2")).toBe(false);
    expect(lineMatches(orange, "12")).toBe(false);
  });

  it("matches a bus by number or street name, and the REM by name", async () => {
    const { lineMatches } = await load();

    expect(lineMatches(bus80, "80")).toBe(true);
    expect(lineMatches(bus80, "bus 80")).toBe(true);
    expect(lineMatches(bus80, "Du Parc")).toBe(true);
    expect(lineMatches(bus80, "81")).toBe(false);
    expect(lineMatches(rem, "REM")).toBe(true);
    expect(lineMatches(rem, "A1")).toBe(true);
    expect(lineMatches(orange, "REM")).toBe(false);
  });
});

describe("pickStop", () => {
  it("finds a metro station on its line, ignoring accents and the word Station", async () => {
    const { pickStop } = await load();

    expect(
      pickStop(STOPS, { mode: "metro", line: "Orange", name: "Cote Vertu" }, null, "p")
    ).toMatchObject({
      id: "cote-vertu",
    });
    expect(
      pickStop(STOPS, { mode: "metro", line: "Orange", name: "Station Plamondon" }, null, "p")
    ).toMatchObject({
      id: "plamondon",
    });
  });

  it("takes the platform on the line asked for at a transfer station", async () => {
    const { pickStop } = await load();

    expect(
      pickStop(STOPS, { mode: "metro", line: "Orange", name: "Berri" }, null, "p")
    ).toMatchObject({ id: "berri-o" });
    expect(
      pickStop(STOPS, { mode: "metro", line: "Green", name: "Berri-UQAM" }, null, "p")
    ).toMatchObject({ id: "berri-g" });
  });

  it("treats the same stop on both sides of a street as one and takes the nearer", async () => {
    const { pickStop } = await load();

    const near = { lat: 45.52385, lon: -73.58985 };
    expect(
      pickStop(STOPS, { mode: "bus", line: "80", name: "du Parc & Laurier" }, near, "p")
    ).toMatchObject({ id: "parc-b" });
  });

  it("never guesses between different names: lists them instead", async () => {
    const { pickStop } = await load();

    expect(
      pickStop(STOPS, { mode: "bus", line: "160", name: "Plamondon" }, null, "legs[0].from")
    ).toEqual({
      path: "legs[0].from",
      message: 'More than one bus stop matches "Plamondon"',
      candidates: ["Plamondon / Trans Island", "Plamondon / Décarie"],
    });
  });

  it("says when nothing matches, with the closest names on that line", async () => {
    const { pickStop } = await load();

    expect(
      pickStop(STOPS, { mode: "metro", line: "Orange", name: "Plamonde" }, null, "p")
    ).toMatchObject({
      message: 'No metro station "Plamonde" on Orange',
      candidates: ["Station Plamondon"],
    });
    expect(pickStop(STOPS, { mode: "metro", line: "Purple", name: "Berri" }, null, "p")).toEqual({
      path: "p",
      message: 'No metro line "Purple" found',
    });
    // a station that exists, but not on the line said
    expect(
      pickStop(STOPS, { mode: "metro", line: "Orange", name: "Brossard" }, null, "p")
    ).toMatchObject({
      message: 'No metro station "Brossard" on Orange',
    });
  });

  it("finds a REM station without a line", async () => {
    const { pickStop } = await load();

    expect(pickStop(STOPS, { mode: "rem", name: "Brossard" }, null, "p")).toMatchObject({
      id: "brossard",
    });
  });
});

describe("loadStops", () => {
  beforeEach(() => {
    otp.otpQuery.mockReset();
  });

  it("asks once and keeps the list for six hours", async () => {
    const { loadStops, clearStopCache } = await load();
    clearStopCache();
    otp.otpQuery.mockResolvedValue({
      data: {
        stops: [{ gtfsId: "1:1", name: "A", lat: 1, lon: 2, vehicleMode: "BUS", routes: null }],
      },
    });

    const first = await loadStops(1_000);
    const again = await loadStops(1_000 + 60_000);

    expect(first).toEqual([{ id: "1:1", name: "A", lat: 1, lon: 2, mode: "BUS", routes: [] }]);
    expect(again).toBe(first);
    expect(otp.otpQuery).toHaveBeenCalledOnce();

    await loadStops(1_000 + 7 * 3_600_000);
    expect(otp.otpQuery).toHaveBeenCalledTimes(2);
  });

  it("passes the planner's error through and caches nothing", async () => {
    const { loadStops, clearStopCache } = await load();
    clearStopCache();
    otp.otpQuery.mockResolvedValue({ error: "off" });

    expect(await loadStops()).toEqual({ error: "off" });
    expect(await loadStops()).toEqual({ error: "off" });
    expect(otp.otpQuery).toHaveBeenCalledTimes(2);
  });
});

describe("sampleWhen", () => {
  it("uses the next weekday so the planner has service", async () => {
    const { sampleWhen } = await load();

    expect(sampleWhen(new Date("2026-12-21T15:00:00Z"))).toEqual({
      date: "2026-12-22",
      time: "12:00",
    });
    expect(sampleWhen(new Date("2026-12-25T15:00:00Z"))).toEqual({
      date: "2026-12-28",
      time: "12:00",
    });
  });
});

const WALK = (seconds: number, points = "??") => ({
  data: {
    plan: {
      itineraries: [
        {
          duration: seconds,
          legs: [
            {
              mode: "WALK",
              duration: seconds,
              from: { name: "a", lat: 0, lon: 0 },
              to: { name: "b", lat: 0, lon: 0 },
              route: null,
              agency: null,
              legGeometry: { points },
            },
          ],
        },
      ],
    },
  },
});

const rideItinerary = (legs: unknown[]) => ({
  data: { plan: { itineraries: [{ duration: 900, legs }] } },
});
const rideLegOf = (route: typeof orange, from: TransitStop, to: TransitStop, seconds: number) => ({
  mode: route.mode,
  duration: seconds,
  from: { name: from.name, lat: from.lat, lon: from.lon },
  to: { name: to.name, lat: to.lat, lon: to.lon },
  agency: route.agency,
  route: { shortName: route.shortName, longName: route.longName },
  legGeometry: { points: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
});

describe("walkLeg and rideLeg", () => {
  beforeEach(() => {
    otp.otpQuery.mockReset();
  });

  it("takes a walk's path and minutes from the planner", async () => {
    const { walkLeg } = await load();
    otp.otpQuery.mockResolvedValue(WALK(540, "_p~iF~ps|U_ulLnnqC_mqNvxq`@"));

    const walked = await walkLeg(
      { name: "Home", lat: 45.5, lon: -73.6 },
      { name: "Stop", lat: 45.51, lon: -73.61 }
    );

    expect(walked.minutes).toBe(9);
    expect(walked.leg).toMatchObject({ mode: "WALK", from: { name: "Home" } });
    expect(walked.leg.path).toHaveLength(3);
    expect(walked.leg.approximate).toBeUndefined();
  });

  it("falls back to a flagged straight line at walking pace when the planner is down", async () => {
    const { walkLeg } = await load();
    otp.otpQuery.mockResolvedValue({ error: "unreachable" });

    const walked = await walkLeg(
      { name: "Home", lat: 45.5, lon: -73.6 },
      { name: "Stop", lat: 45.5, lon: -73.59 }
    );

    expect(walked.leg).toMatchObject({
      approximate: true,
      path: [
        [45.5, -73.6],
        [45.5, -73.59],
      ],
    });
    expect(walked.minutes).toBeGreaterThan(5);
  });

  it("draws a ride from the matching leg of a planned trip", async () => {
    const { rideLeg } = await load();
    const [from, to] = [STOPS[2], STOPS[4]];
    otp.otpQuery.mockResolvedValue(
      rideItinerary([rideLegOf(bus80, from, to, 100), rideLegOf(orange, from, to, 1260)])
    );

    const ride = await rideLeg("metro", "Orange", from, to);

    expect(ride.minutes).toBe(21);
    expect(ride.leg).toMatchObject({
      mode: "SUBWAY",
      agency: STM.name,
      line: "2",
      from: { name: "Station Plamondon" },
    });
    expect(ride.leg.approximate).toBeUndefined();
  });

  it("flags a straight line, with no minutes, when no planned leg matches", async () => {
    const { rideLeg } = await load();
    const [from, to] = [STOPS[2], STOPS[4]];
    otp.otpQuery.mockResolvedValue({ error: "off" });

    const ride = await rideLeg("metro", "Orange", from, to);

    expect(ride.minutes).toBe(0);
    expect(ride.leg).toMatchObject({ approximate: true, line: "2", agency: STM.name });
    expect(ride.leg.path).toHaveLength(2);
  });
});

describe("buildCommute", () => {
  beforeEach(() => {
    otp.otpQuery.mockReset();
    // plans: a ride leg for whatever stops were asked, else a 6 minute walk
    otp.otpQuery.mockImplementation(
      async (
        _query: string,
        variables: {
          modes: { mode: string }[];
          from: { lat: number; lon: number };
          to: { lat: number; lon: number };
        }
      ) => {
        if (variables.modes.some((mode) => mode.mode === "TRANSIT")) {
          const from = STOPS.find(
            (s) => s.lat === variables.from.lat && s.lon === variables.from.lon
          );
          const to = STOPS.find((s) => s.lat === variables.to.lat && s.lon === variables.to.lon);
          const route = from?.routes[0] as typeof orange;
          return from && to
            ? rideItinerary([rideLegOf(route, from, to, 840)])
            : { error: "no route" };
        }
        return WALK(360, "_p~iF~ps|U_ulLnnqC_mqNvxq`@");
      }
    );
  });

  const home = { name: "12 Rue Test", lat: 45.5, lon: -73.56 };
  const venue = { name: "Pins and Co", lat: 45.495, lon: -73.65 };
  const leftAt = new Date("2026-12-12T23:30:00Z");

  it("forms the trip: walk to the station, the metro, a walk to the bus, the bus, a walk to the venue", async () => {
    const { buildCommute } = await load();

    const built = await buildCommute(
      {
        direction: "there",
        leftAt,
        legs: [
          { mode: "metro", line: "Orange", from: "Berri-UQAM", to: "Plamondon" },
          { mode: "bus", line: "160", from: "Plamondon / Décarie", to: "Plamondon / Trans Island" },
        ],
      },
      { origin: home, destination: venue },
      "commutes[0]",
      STOPS
    );

    if ("problems" in built) throw new Error(JSON.stringify(built.problems));
    expect(built.plan.legs.map((leg) => `${leg.mode} ${leg.line ?? ""}`.trim())).toEqual([
      "WALK",
      "SUBWAY 2",
      "WALK",
      "BUS 160",
      "WALK",
    ]);
    expect(built.plan.legs[1]).toMatchObject({
      from: { name: "Station Berri-UQAM" },
      to: { name: "Station Plamondon" },
    });
    expect(built.plan.minutes).toBe(6 + 14 + 6 + 14 + 6);
    expect(built.plan.start).toBe(leftAt.toISOString());
    expect(built.plan.end).toBe(new Date(leftAt.getTime() + 46 * 60_000).toISOString());
    expect(built.approximate).toBe(false);
    expect(built.steps).toEqual([
      "Walk 6 min to Station Berri-UQAM",
      "STM 2: Station Berri-UQAM to Station Plamondon (14 min)",
      "Walk 6 min to Plamondon / Décarie",
      "STM 160: Plamondon / Décarie to Plamondon / Trans Island (14 min)",
      "Walk 6 min to Pins and Co",
    ]);
  });

  it("leaves out a walk that is too far to be on foot, and says so", async () => {
    const { buildCommute } = await load();
    const farAway = { name: "Their saved home", lat: 45.6, lon: -73.3 };

    const built = await buildCommute(
      {
        direction: "there",
        leftAt,
        legs: [{ mode: "metro", line: "Orange", from: "Berri", to: "Plamondon" }],
      },
      { origin: farAway, destination: farAway },
      "c",
      STOPS
    );

    if ("problems" in built) throw new Error("unexpected");
    expect(built.plan.legs.map((leg) => leg.mode)).toEqual(["SUBWAY"]);
    expect(built.warnings).toHaveLength(2);
    expect(built.warnings[0]).toMatch(
      /^Left out the walk from Their saved home to Station Berri-UQAM: \d+\.\d km apart/
    );
    expect(built.approximate).toBe(false);
  });

  it("skips the walks it cannot place: no known start or end means it begins and ends at a stop", async () => {
    const { buildCommute } = await load();

    const built = await buildCommute(
      {
        direction: "back",
        leftAt,
        legs: [{ mode: "metro", line: "2", from: "Plamondon", to: "Berri" }],
      },
      { origin: null, destination: null },
      "commutes[0]",
      STOPS
    );

    if ("problems" in built) throw new Error("unexpected");
    expect(built.plan.legs.map((leg) => leg.mode)).toEqual(["SUBWAY"]);
  });

  it("does not add a walk between points that are within a minute of each other", async () => {
    const { buildCommute } = await load();
    const atStation = { name: "Station Berri-UQAM", lat: 45.5155, lon: -73.5614 };

    const built = await buildCommute(
      {
        direction: "there",
        leftAt,
        legs: [{ mode: "metro", line: "Orange", from: "Berri", to: "Plamondon" }],
      },
      { origin: atStation, destination: null },
      "c",
      STOPS
    );

    if ("problems" in built) throw new Error("unexpected");
    expect(built.plan.legs).toHaveLength(1);
  });

  it("uses a stated total over the sum of the legs", async () => {
    const { buildCommute } = await load();

    const built = await buildCommute(
      {
        direction: "there",
        leftAt,
        minutes: 75,
        legs: [{ mode: "metro", line: "Orange", from: "Berri", to: "Plamondon" }],
      },
      { origin: null, destination: null },
      "c",
      STOPS
    );

    if ("problems" in built) throw new Error("unexpected");
    expect(built.plan.minutes).toBe(75);
    expect(built.plan.end).toBe(new Date(leftAt.getTime() + 75 * 60_000).toISOString());
  });

  it("a walk-only commute needs both ends, and walks between them", async () => {
    const { buildCommute } = await load();
    const input = { direction: "there" as const, leftAt, legs: [{ mode: "walk" as const }] };

    expect(await buildCommute(input, { origin: home, destination: null }, "c", STOPS)).toEqual({
      problems: [{ path: "c", message: "A walk-only commute needs both from and to" }],
    });
    const near = { name: "Corner shop", lat: 45.505, lon: -73.565 };
    const built = await buildCommute(input, { origin: home, destination: near }, "c", STOPS);
    if ("problems" in built) throw new Error("unexpected");
    expect(built.plan.legs.map((leg) => leg.mode)).toEqual(["WALK"]);
    expect(await buildCommute(input, { origin: home, destination: venue }, "c", STOPS)).toEqual({
      problems: [
        { path: "c", message: "Too far apart to be a walk; add the bus, metro or train legs" },
      ],
    });
  });

  it("collects every unmatched station at once, with the path to each", async () => {
    const { buildCommute } = await load();

    const built = await buildCommute(
      {
        direction: "there",
        leftAt,
        legs: [
          { mode: "metro", line: "Orange", from: "Berri", to: "Nowhere" },
          { mode: "bus", line: "160", from: "Plamondon", to: "Plamondon / Décarie" },
        ],
      },
      { origin: null, destination: null },
      "commutes[3]",
      STOPS
    );

    expect("problems" in built && built.problems.map((problem) => problem.path)).toEqual([
      "commutes[3].legs[0].to",
      "commutes[3].legs[1].from",
    ]);
  });

  it("asks for minutes when the planner could not time a leg, unless the total is given", async () => {
    const { buildCommute } = await load();
    otp.otpQuery.mockResolvedValue({ error: "unreachable" });
    const legs = [{ mode: "metro" as const, line: "Orange", from: "Berri", to: "Plamondon" }];

    const asked = await buildCommute(
      { direction: "there", leftAt, legs },
      { origin: null, destination: null },
      "c",
      STOPS
    );
    expect("problems" in asked && asked.problems[0].message).toMatch(/give minutes/);

    const given = await buildCommute(
      { direction: "there", leftAt, legs: [{ ...legs[0], minutes: 14 }] },
      { origin: null, destination: null },
      "c",
      STOPS
    );
    if ("problems" in given) throw new Error("unexpected");
    expect(given.plan.minutes).toBe(14);
    expect(given.approximate).toBe(true);
  });
});

describe("buildCommute with an Uber", () => {
  const home = { name: "12 Rue Test", lat: 45.5, lon: -73.56 };
  const venue = { name: "Pins and Co", lat: 45.495, lon: -73.65 };
  const leftAt = new Date("2026-12-12T23:30:00Z");
  const drive = {
    start: "2026-12-12T23:30:00Z",
    end: "2026-12-12T23:48:00Z",
    minutes: 18,
    legs: [
      {
        mode: "CAR",
        agency: "Uber",
        line: "Uber",
        from: home,
        to: venue,
        path: [
          [45.5, -73.56],
          [45.495, -73.65],
        ] as [number, number][],
      },
    ],
  };
  const where: Record<string, typeof home> = { "12 Rue Test": home, "Pins and Co": venue };
  const locate = async (text: string) => where[text] ?? null;

  beforeEach(() => {
    otp.otpQuery.mockReset();
    otp.otpQuery.mockResolvedValue(WALK(360, "_p~iF~ps|U_ulLnnqC_mqNvxq`@"));
    otp.planUber.mockReset();
    otp.planUber.mockResolvedValue(drive);
  });

  it("draws an Uber between two places with the drive's path and minutes", async () => {
    const { buildCommute } = await load();

    const built = await buildCommute(
      {
        direction: "there",
        leftAt,
        legs: [{ mode: "uber", from: "12 Rue Test", to: "Pins and Co" }],
      },
      { origin: null, destination: null },
      "c",
      STOPS,
      locate
    );

    if ("problems" in built) throw new Error(JSON.stringify(built.problems));
    expect(otp.planUber).toHaveBeenCalledWith({ from: home, to: venue, departAt: leftAt });
    expect(built.plan.minutes).toBe(18);
    expect(built.plan.legs).toHaveLength(1);
    expect(built.plan.legs[0]).toMatchObject({ mode: "CAR", agency: "Uber", line: "Uber" });
    expect(built.steps).toEqual(["Uber: 12 Rue Test to Pins and Co (18 min)"]);
    expect(built.approximate).toBe(false);
  });

  it("starts where the metro ended and ends at the commute's destination when not told", async () => {
    const { buildCommute } = await load();
    otp.otpQuery.mockImplementation(
      async (
        _q: string,
        vars: {
          modes: { mode: string }[];
          from: { lat: number; lon: number };
          to: { lat: number; lon: number };
        }
      ) => {
        if (vars.modes.some((m) => m.mode === "TRANSIT")) {
          const from = STOPS.find((x) => x.lat === vars.from.lat && x.lon === vars.from.lon);
          const to = STOPS.find((x) => x.lat === vars.to.lat && x.lon === vars.to.lon);
          return from && to ? rideItinerary([rideLegOf(orange, from, to, 840)]) : { error: "none" };
        }
        return WALK(120, "_p~iF~ps|U_ulLnnqC_mqNvxq`@");
      }
    );

    const built = await buildCommute(
      {
        direction: "back",
        leftAt,
        legs: [
          { mode: "metro", line: "Orange", from: "Berri-UQAM", to: "Plamondon" },
          { mode: "uber" },
        ],
      },
      { origin: null, destination: home },
      "c",
      STOPS,
      locate
    );

    if ("problems" in built) throw new Error(JSON.stringify(built.problems));
    const uber = otp.planUber.mock.calls[0][0];
    expect(uber.from).toMatchObject({ name: "Station Plamondon" });
    expect(uber.to).toBe(home);
    expect(built.plan.legs.map((leg) => leg.mode)).toEqual(["SUBWAY", "CAR"]);
  });

  it("asks for minutes when no drive could be planned, and flags the straight line", async () => {
    const { buildCommute } = await load();
    otp.planUber.mockResolvedValue({ error: "off" });
    const legs = [{ mode: "uber" as const, from: "12 Rue Test", to: "Pins and Co" }];

    const asked = await buildCommute(
      { direction: "there", leftAt, legs },
      { origin: null, destination: null },
      "c",
      STOPS,
      locate
    );
    expect("problems" in asked && asked.problems[0].message).toMatch(/give minutes/);

    const given = await buildCommute(
      { direction: "there", leftAt, legs: [{ ...legs[0], minutes: 25 }] },
      { origin: null, destination: null },
      "c",
      STOPS,
      locate
    );
    if ("problems" in given) throw new Error("unexpected");
    expect(given.plan.minutes).toBe(25);
    expect(given.approximate).toBe(true);
    expect(given.plan.legs[0]).toMatchObject({ mode: "CAR", agency: "Uber", approximate: true });
  });

  it("refuses an address it cannot find or an Uber with nowhere to go", async () => {
    const { buildCommute } = await load();

    const lost = await buildCommute(
      {
        direction: "there",
        leftAt,
        legs: [{ mode: "uber", from: "Nowhere Rd", to: "Pins and Co" }],
      },
      { origin: null, destination: null },
      "c",
      STOPS,
      locate
    );
    expect("problems" in lost && lost.problems).toEqual([
      { path: "c.legs[0].from", message: 'Could not find "Nowhere Rd"' },
    ]);

    const nowhere = await buildCommute(
      { direction: "there", leftAt, legs: [{ mode: "uber", from: "12 Rue Test" }] },
      { origin: null, destination: null },
      "c",
      STOPS,
      locate
    );
    expect("problems" in nowhere && nowhere.problems[0]).toMatchObject({
      path: "c.legs[0].to",
      message: "An Uber leg needs to here",
    });
  });
});
