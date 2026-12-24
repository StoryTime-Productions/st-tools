"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import "leaflet/dist/leaflet.css";
import { arrowsAlong, type buildCommuteMap } from "@/lib/commute-map";
import { Button } from "@/components/ui/button";

type MapData = ReturnType<typeof buildCommuteMap>;

type Phase = "there" | "between" | "home";

const PHASES: { id: Phase; label: string }[] = [
  { id: "there", label: "Getting there" },
  { id: "between", label: "Between stops" },
  { id: "home", label: "Getting home" },
];

/** About 1 km: the least room an arrow needs on a transit leg. */
const TRANSIT_ARROW_GAP = 0.01;

const arrow = (position: [number, number], bearing: number, L: typeof import("leaflet")) =>
  L.marker(position, {
    interactive: false,
    keyboard: false,
    icon: L.divIcon({
      className: "",
      html: `<svg width="20" height="20" viewBox="0 0 20 20" style="transform:rotate(${bearing}deg)"><polygon points="10,1 18,18 10,13 2,18" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`,
      iconSize: [20, 20],
    }),
  });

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

export function CommuteMap({ data, hasKey }: { data: MapData; hasKey: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const dark = useTheme().resolvedTheme === "dark";
  const [phase, setPhase] = useState<Phase>("there");
  const active = phase === "between" && !data.between ? "there" : phase;
  const transitNow = data.transit.filter(
    (rider) => (rider.trip === "back" ? "home" : "there") === active
  );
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
      for (const marker of data.markers) {
        pin(
          "flex size-[26px] items-center justify-center rounded-full border-2 border-white bg-neutral-900 text-xs font-semibold text-white shadow",
          String(marker.number),
          marker.position
        ).bindPopup(text(`${marker.title} · ${marker.time}`));
        points.push(marker.position);
      }
      for (const car of data.cars) {
        car.lines.forEach((line, index) => {
          const trip = car.trips[index];
          if ((trip === "back" ? "home" : "there") !== active) return;
          const label = `${car.driver}'s car: ${trip === "back" ? "Getting home" : "Getting there"}`;
          track(
            L.polyline(line, {
              color: car.color,
              weight: 5,
              dashArray: car.dashed ? "8 8" : undefined,
            })
              .bindTooltip(text(label), { sticky: true })
              .addTo(map!),
            label
          );
          if (!car.dashed) {
            for (const { position, bearing } of arrowsAlong(line)) {
              arrow(position, bearing, L).addTo(map!);
            }
          }
          points.push(...line);
        });
        for (const stop of car.pins) {
          if ((stop.trip === "back" ? "home" : "there") !== active) continue;
          pin(
            "flex size-[22px] items-center justify-center border-2 border-white text-xs text-white shadow " +
              (stop.kind === "home" ? "rounded-md" : "rounded-full"),
            stop.kind === "home" ? "⌂" : "●",
            stop.position,
            car.color
          ).bindTooltip(text(stop.name), { permanent: true, direction: "bottom" });
          points.push(stop.position);
        }
      }
      for (const rider of data.transit.filter(
        (r) => (r.trip === "back" ? "home" : "there") === active
      )) {
        pin(
          "flex size-[22px] items-center justify-center rounded-md border-2 border-white text-xs text-white shadow",
          "🚌",
          rider.position,
          rider.color
        ).bindTooltip(text(`${rider.name} (public transit)`), {
          direction: "top",
          offset: [0, -6],
        });
        points.push(rider.position);
        for (const leg of rider.legs) {
          const legLine = L.polyline(leg.path, {
            color: rider.color,
            weight: 5,
            dashArray: leg.walk ? "1 10" : undefined,
            lineCap: leg.walk ? "round" : undefined,
          })
            .bindTooltip(text(leg.label), { sticky: true })
            .addTo(map);
          // the dotted walk legs stay out of the tab order; the solid legs carry the line and owner
          if (!leg.walk) track(legLine, leg.label);
          if (!leg.walk) {
            for (const { position, bearing } of arrowsAlong(leg.path, 4, TRANSIT_ARROW_GAP)) {
              arrow(position, bearing, L).addTo(map);
            }
          }
          points.push(...leg.path);
        }
      }
      if (active === "between" && data.between) {
        const { legs, dashed, guide } = data.between;
        const lines = dashed
          ? [{ path: guide, label: "Between stops" }]
          : legs.map((leg) => ({
              path: leg.path,
              label: `Stop ${leg.from} to stop ${leg.to}: ${leg.minutes} min`,
            }));
        for (const { path, label } of lines) {
          track(
            L.polyline(path, { color: "#111", weight: 5, dashArray: dashed ? "8 8" : undefined })
              .bindTooltip(text(label), { sticky: true })
              .addTo(map),
            label
          );
          if (!dashed) {
            for (const { position, bearing } of arrowsAlong(path)) {
              arrow(position, bearing, L).addTo(map);
            }
          }
          points.push(...path);
        }
      }
      if (points.length > 0) map.fitBounds(points, { padding: [24, 24] });
      else map.setView([45.5019, -73.5674], 11); // Montreal
      for (const [line, label] of tabbable) focusable(line, label);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [data, hasKey, dark, active]);

  if (!hasKey) {
    return <p className="text-muted-foreground text-sm">The map isn&apos;t set up yet.</p>;
  }

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Map phase" className="flex flex-wrap gap-2">
        {PHASES.filter(({ id }) => id !== "between" || data.between).map(({ id, label }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            className="max-sm:h-11"
            variant={active === id ? "default" : "outline"}
            aria-pressed={active === id}
            onClick={() => setPhase(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div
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
      {data.cars.length > 0 ? (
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
      {transitLegible.length > 0 ? (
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
      {data.cars.some((car) => !car.dashed && car.lines.length > 0) ||
      transitNow.some((rider) => rider.legs.some((leg) => !leg.walk)) ||
      (data.between && !data.between.dashed) ? (
        <p className="text-muted-foreground text-xs">Arrows show the direction of travel.</p>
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
      {transitNow.length > 0 ? (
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
    </div>
  );
}
