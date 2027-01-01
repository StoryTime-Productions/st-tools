"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import "leaflet/dist/leaflet.css";
import { arrowsAlong, offsetPath, type buildCommuteMap } from "@/lib/commute-map";
import { Button } from "@/components/ui/button";

type MapData = ReturnType<typeof buildCommuteMap>;

type Phase = "there" | "between" | "home";

const PHASES: { id: Phase; label: string }[] = [
  { id: "there", label: "Getting there" },
  { id: "between", label: "Between stops" },
  { id: "home", label: "Getting home" },
];

/** How far apart, in pixels, lines sharing a road are drawn. */
const LANE = 5;

/** Direction chevrons sit inside the line: their size and spacing, in pixels at any zoom. */
const ARROW_SIZE = 8;
const ARROW_EVERY = 24;

const arrow = (position: [number, number], bearing: number, L: typeof import("leaflet")) =>
  L.marker(position, {
    interactive: false,
    keyboard: false,
    pane: "arrows",
    icon: L.divIcon({
      className: "",
      html: `<svg width="${ARROW_SIZE}" height="${ARROW_SIZE}" viewBox="0 0 8 8" style="display:block;transform:rotate(${bearing}deg)"><path d="M1.5 5.5 4 2.5 6.5 5.5" fill="none" stroke="#fff" stroke-opacity="0.75" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      iconSize: [ARROW_SIZE, ARROW_SIZE],
    }),
  });

/** Within about 100 m of a numbered stop, which already marks the spot. */
const atStop = (markers: MapData["markers"], [lat, lng]: [number, number]) =>
  markers.some(({ position }) => Math.hypot(position[0] - lat, (position[1] - lng) * 0.7) < 0.0009);

const text = (value: string) =>
  Object.assign(document.createElement("div"), { textContent: value });

/**
 * Leaflet draws a path as an SVG element that Tab cannot reach. Make it a tab stop with the owner's name as its
 * label; focusing it opens the same tooltip as hovering and thickens the line so the focus is visible.
 * The element only exists once the map has a view, so call this after fitBounds/setView.
 */
const focusable = (line: import("leaflet").Polyline, label: string) => {
  const element = line.getElement();
  if (!element) return line;
  element.setAttribute("tabindex", "0");
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", label);
  const weight = line.options.weight ?? 5;
  element.addEventListener("focus", () => {
    line.setStyle({ weight: weight + 3 });
    line.openTooltip(line.getCenter());
  });
  element.addEventListener("blur", () => {
    line.setStyle({ weight });
    line.closeTooltip();
  });
  return line;
};

export function CommuteMap({
  data: latest,
  hasKey,
  riders,
  title = "Commute",
}: {
  data: MapData;
  hasKey: boolean;
  /** Who travelled which way, shown under the map for the direction picked; replaces the legend. */
  riders?: { there: React.ReactNode; home: React.ReactNode };
  /** The card's heading; the direction switch sits on its line, at the right. */
  title?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const dark = useTheme().resolvedTheme === "dark";
  // every re-fetch of the page hands over a new object; redraw only when what it says has changed
  const [data, setData] = useState(latest);
  if (JSON.stringify(latest) !== JSON.stringify(data)) setData(latest);
  const [phase, setPhase] = useState<Phase>("there");
  // whose line is picked out; null draws everyone's
  const [only, setOnly] = useState<string | null>(null);
  const active = phase === "between" && !data.between ? "there" : phase;
  const transitNow = data.transit.filter(
    (rider) => (rider.trip === "back" ? "home" : "there") === active
  );
  const trip = active === "home" ? "back" : "there";
  // one choice per line that can be drawn for this direction
  const people =
    !riders || active === "between"
      ? []
      : [
          ...data.cars
            .filter((car) => car.trips.includes(trip) || car.pins.some((pin) => pin.trip === trip))
            .map((car) => ({ key: car.id, label: `${car.driver}'s car`, color: car.color })),
          ...transitNow.map((rider) => ({
            key: rider.userId,
            label: rider.name,
            color: rider.color,
          })),
        ];
  // a finished hangout: the effect needs the fact, not the lists themselves
  const recorded = Boolean(riders);
  // someone picked for the other direction may have no line in this one
  const shown = people.some((person) => person.key === only) ? only : null;
  const transitLegible = [
    ...new Map(data.transit.filter((r) => r.legs.length > 0).map((r) => [r.userId, r])).values(),
  ];
  const showTransitCredit = transitNow.some((rider) => rider.legs.some((leg) => !leg.walk));

  useEffect(() => {
    if (!hasKey || !container.current) return;
    let map: import("leaflet").Map | undefined;
    let cancelled = false;
    const tabbable: [import("leaflet").Polyline, string][] = [];
    const track = (line: import("leaflet").Polyline, label: string) => {
      tabbable.push([line, label]);
      return line;
    };
    void import("leaflet").then((L) => {
      if (cancelled || !container.current) return;
      map = L.map(container.current, { attributionControl: false });
      // chevrons sit above the lines but under every pin
      const arrowPane = map.createPane("arrows");
      arrowPane.style.zIndex = "450";
      arrowPane.style.pointerEvents = "none";
      L.tileLayer(`/api/map-tiles/{z}/{x}/{y}${dark ? "?style=night" : ""}`, {
        maxZoom: 22,
      }).addTo(map);

      const pin = (className: string, html: string, position: [number, number], color?: string) =>
        L.marker(position, {
          icon: L.divIcon({
            className: "",
            html: `<div class="${className}" style="${color ? `background:${color}` : ""}">${html}</div>`,
            iconSize: [26, 26],
          }),
        }).addTo(map!);

      const points: [number, number][] = [];
      // with everyone's lines up, names bury the lines
      const crowded = recorded && !shown;
      // lines that carry arrows, or sit in a lane so that no colour hides another
      const lines: {
        line: import("leaflet").Polyline;
        path: [number, number][];
        lane: number;
        directed: boolean;
        arrows: import("leaflet").Marker[];
        /** A ring where a car sets off; transit riders have their own pin there. */
        start?: import("leaflet").Marker;
      }[] = [];
      let lane = 0;
      // transit is drawn after the cars but belongs under them
      const behind: import("leaflet").Polyline[] = [];
      for (const marker of data.markers) {
        pin(
          "flex size-[26px] items-center justify-center rounded-full border-2 border-white bg-neutral-900 text-xs font-semibold text-white shadow",
          String(marker.number),
          marker.position
        ).bindPopup(text(`${marker.title} · ${marker.time}`));
        points.push(marker.position);
      }
      for (const car of data.cars) {
        if (shown && shown !== car.id) continue;
        car.lines.forEach((line, index) => {
          const trip = car.trips[index];
          if ((trip === "back" ? "home" : "there") !== active) return;
          const label = `${car.driver}'s car: ${trip === "back" ? "Getting home" : "Getting there"}`;
          const drawn = L.polyline(line, {
            color: car.color,
            weight: 6,
            dashArray: car.dashed ? "8 8" : undefined,
          })
            .bindTooltip(text(label), { sticky: true })
            .addTo(map!);
          track(drawn, label);
          // a car setting off from a stop is already marked by its number
          const start = atStop(data.markers, line[0])
            ? undefined
            : L.marker(line[0], {
                keyboard: false,
                icon: L.divIcon({
                  className: "",
                  html: `<div class="size-4 rounded-full bg-white shadow" style="border:4px solid ${car.color}"></div>`,
                  iconSize: [16, 16],
                }),
              })
                .bindTooltip(text(`${car.driver}'s car starts here`), { direction: "top" })
                .addTo(map!);
          lines.push({
            start,
            line: drawn,
            path: line,
            lane: crowded ? lane : 0,
            directed: !car.dashed,
            arrows: [],
          });
          points.push(...line);
        });
        lane += 1;
        for (const stop of car.pins) {
          if ((stop.trip === "back" ? "home" : "there") !== active) continue;
          pin(
            "flex size-[22px] items-center justify-center border-2 border-white text-xs text-white shadow " +
              (stop.kind === "home" ? "rounded-md" : "rounded-full"),
            stop.kind === "home" ? "⌂" : "●",
            stop.position,
            car.color
          ).bindTooltip(text(stop.name), { permanent: !crowded, direction: "bottom" });
          points.push(stop.position);
        }
      }
      const travelling = data.transit.filter(
        (r) => (r.trip === "back" ? "home" : "there") === active && (!shown || shown === r.userId)
      );
      // riders making the very same trip would hide each other: draw them as one
      const together = new Map<string, typeof travelling>();
      for (const rider of travelling) {
        const key = recorded
          ? JSON.stringify([rider.position, rider.legs.map((leg) => leg.path)])
          : rider.userId;
        together.set(key, [...(together.get(key) ?? []), rider]);
      }
      for (const group of together.values()) {
        const [rider] = group;
        const names = group.map((r) => r.name).join(", ");
        const color = group.length > 1 ? "#475569" : rider.color;
        pin(
          "flex size-[22px] items-center justify-center rounded-md border-2 border-white text-xs text-white shadow",
          "🚌",
          rider.position,
          color
        ).bindTooltip(text(`${names} (public transit)`), {
          direction: "top",
          offset: [0, -6],
        });
        points.push(rider.position);
        // with no planned route, a dashed line says where they set off from, like an unrouted car
        const venue = data.markers[0]?.position;
        if (recorded && rider.legs.length === 0 && venue) {
          const guide = L.polyline([rider.position, venue], {
            color,
            weight: 6,
            dashArray: "8 8",
          })
            .bindTooltip(text(names), { sticky: true })
            .addTo(map);
          behind.push(guide);
          track(guide, names);
          points.push(venue);
        }
        for (const leg of rider.legs) {
          const label = leg.label.replace(rider.name, names);
          const legLine = L.polyline(leg.path, {
            color,
            weight: 6,
            dashArray: leg.walk ? "1 10" : undefined,
            lineCap: leg.walk ? "round" : undefined,
          })
            .bindTooltip(text(label), { sticky: true })
            .addTo(map);
          behind.push(legLine);
          // the dotted walk legs stay out of the tab order; the solid legs carry the line and owner
          if (!leg.walk) track(legLine, label);
          if (!leg.walk) {
            lines.push({
              line: legLine,
              path: leg.path,
              lane: 0,
              directed: true,
              arrows: [],
            });
          }
          points.push(...leg.path);
        }
      }
      if (active === "between" && data.between) {
        const { legs, dashed, guide } = data.between;
        const hops = dashed
          ? [{ path: guide, label: "Between stops" }]
          : legs.map((leg) => ({
              path: leg.path,
              label: `Stop ${leg.from} to stop ${leg.to}: ${leg.minutes} min`,
            }));
        for (const { path, label } of hops) {
          const hop = L.polyline(path, {
            color: "#111",
            weight: 6,
            dashArray: dashed ? "8 8" : undefined,
          })
            .bindTooltip(text(label), { sticky: true })
            .addTo(map);
          track(hop, label);
          lines.push({ line: hop, path, lane: 0, directed: !dashed, arrows: [] });
          points.push(...path);
        }
      }
      if (points.length > 0) map.fitBounds(points, { padding: [24, 24] });
      else map.setView([45.5019, -73.5674], 11); // Montreal
      // a line has no element to reorder until the map has a view
      for (const line of behind) line.bringToBack();
      // lanes and arrow spacing are in pixels, so they are laid out again at every zoom
      const layOut = () => {
        // ARROW_EVERY pixels in degrees of latitude, near Montreal
        const gap = (ARROW_EVERY * 360 * 0.7) / (256 * 2 ** map!.getZoom());
        for (const entry of lines) {
          let path = entry.path;
          if (entry.lane > 0) {
            // simplified first: segments shorter than the offset would fold into spikes
            const flat = L.LineUtil.simplify(
              path.map((point) => map!.latLngToLayerPoint(point)),
              2
            );
            // to one side only: centred, a car's return leg would cover one going the other way
            path = offsetPath(flat, entry.lane * LANE).map(({ x, y }): [number, number] => {
              const { lat, lng } = map!.layerPointToLatLng([x, y]);
              return [lat, lng];
            });
            entry.line.setLatLngs(path);
            entry.start?.setLatLng(path[0]);
          }
          for (const old of entry.arrows) old.remove();
          entry.arrows = entry.directed
            ? arrowsAlong(path, 150, gap).map(({ position, bearing }) =>
                arrow(position, bearing, L).addTo(map!)
              )
            : [];
        }
      };
      layOut();
      map.on("zoomend", layOut);
      for (const [line, label] of tabbable) focusable(line, label);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [data, hasKey, dark, active, shown, recorded]);

  const noKey = <p className="text-muted-foreground text-sm">The map isn&apos;t set up yet.</p>;
  const heading = <h2 className="text-base leading-none font-semibold">{title}</h2>;
  if (!hasKey && !riders) {
    return (
      <div className="space-y-3">
        {heading}
        {noKey}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {heading}
        <div
          role="group"
          aria-label="Map phase"
          className="ml-auto flex flex-wrap justify-end gap-2"
        >
          {PHASES.filter(({ id }) => id !== "between" || data.between).map(({ id, label }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              className="max-sm:h-11"
              variant={active === id ? "default" : "outline"}
              aria-pressed={active === id}
              aria-label={label}
              onClick={() => setPhase(id)}
            >
              {/* short words below sm keep the toggle on the heading's line */}
              <span className="sm:hidden">
                {label.replace("Getting ", "").replace(/^./, (first) => first.toUpperCase())}
              </span>
              <span className="max-sm:hidden">{label}</span>
            </Button>
          ))}
        </div>
      </div>
      {people.length > 0 ? (
        <div role="group" aria-label="Whose line to show" className="flex flex-wrap gap-2">
          {[{ key: null, label: "Everyone", color: null }, ...people].map((person) => (
            <Button
              key={person.key ?? "everyone"}
              type="button"
              size="sm"
              className="h-auto min-h-8 max-w-full rounded-full text-left whitespace-normal max-sm:min-h-11"
              variant={shown === person.key ? "default" : "outline"}
              aria-pressed={shown === person.key}
              onClick={() => setOnly(person.key)}
            >
              {person.color ? (
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-full"
                  style={{ background: person.color }}
                />
              ) : null}
              {person.label}
            </Button>
          ))}
        </div>
      ) : null}
      {hasKey ? null : noKey}
      <div
        hidden={!hasKey}
        ref={container}
        className="relative z-0 h-80 w-full overflow-hidden rounded-2xl sm:h-96"
        role="group"
        aria-label="Map of the hangout's stops and carpool routes. The itinerary lists the same stops."
      />
      <p className="text-muted-foreground text-xs">
        © TomTom
        {showTransitCredit ? (
          <>
            {" · Transit data: STM, exo ("}
            <a
              href="https://www.donneesquebec.ca/licence/#cc-by"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2"
            >
              CC BY 4.0
            </a>
            {"), REM"}
          </>
        ) : null}
      </p>
      {!riders && data.cars.length > 0 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {data.cars.map((car) => (
            <li key={car.id} className="flex items-center gap-2">
              <span
                aria-hidden
                className="inline-block h-0 w-6 border-t-4"
                style={{ borderColor: car.color, borderTopStyle: car.dashed ? "dashed" : "solid" }}
              />
              {car.driver}&apos;s car
            </li>
          ))}
        </ul>
      ) : null}
      {!riders && transitLegible.length > 0 ? (
        <ul aria-label="Public transit riders" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {transitLegible.map((rider) => (
            <li key={rider.userId} className="flex items-center gap-2">
              <span
                aria-hidden
                className="inline-block h-0 w-6 border-t-4"
                style={{ borderColor: rider.color }}
              />
              {rider.name} (public transit)
            </li>
          ))}
        </ul>
      ) : null}
      {active === "between" && data.between && !data.between.dashed ? (
        <ul className="text-sm">
          {data.between.legs.map((leg) => (
            <li key={leg.from}>
              Stop {leg.from} to stop {leg.to}: {leg.minutes} min
            </li>
          ))}
        </ul>
      ) : null}
      {!riders && transitNow.length > 0 ? (
        <p className="text-sm">
          <span className="text-muted-foreground">
            By public transit: {transitNow.map((rider) => rider.name).join(", ")}.
            {data.planners.length > 0 ? " Plan the trip: " : ""}
          </span>
          {data.planners.map((planner, index) => (
            <span key={planner.url}>
              {index > 0 ? " · " : null}
              <a
                href={planner.url}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
              >
                {planner.label}
              </a>
            </span>
          ))}
        </p>
      ) : null}
      {data.cars.some((car) => car.needsStart) ? (
        <p className="text-muted-foreground text-sm">
          Needs a start address:{" "}
          {data.cars
            .filter((car) => car.needsStart)
            .map((car) => `${car.driver}'s car`)
            .join(", ")}
        </p>
      ) : null}
      {data.notOnMap.length > 0 ? (
        <p className="text-muted-foreground text-sm">Not on map: {data.notOnMap.join(", ")}</p>
      ) : null}
      {riders && active !== "between" ? riders[active] : null}
    </div>
  );
}
