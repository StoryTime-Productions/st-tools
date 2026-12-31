import { RouteStrip } from "@/components/transit/line-badge";
import { CAR_COLORS, TRANSIT_COLORS } from "@/lib/commute-map";
import type { DirectionRiders } from "@/lib/who-came";

const list = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The key to a line on the map. */
function Swatch({ color, dashed = false }: { color: string; dashed?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="mt-2.5 inline-block h-0 w-6 shrink-0 border-t-4"
      style={{ borderColor: color, borderTopStyle: dashed ? "dashed" : "solid" }}
    />
  );
}

function Trip({ row }: { row: DirectionRiders["transit"][number]["row"] }) {
  const { route, mode } = row;
  if (route && !("error" in route))
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <RouteStrip legs={route.legs} />
        <span className="text-muted-foreground">{route.minutes} min</span>
      </span>
    );
  return (
    <span className="block">
      {mode === "UBER" ? "Uber" : "Public transit"} from {row.startAddress.split(",")[0]}
    </span>
  );
}

/** The cars and commuters for one direction, listed under the commute map. */
export function CommuteRiders({ data }: { data: DirectionRiders }) {
  const { cars, transit, others } = data;
  const noted = others.filter((person) => person.note);
  const unrecorded = others.filter((person) => !person.note);
  return (
    <div className="space-y-4 text-sm">
      {/* side by side from md up; a group with nobody in it gives its column to the others */}
      <div className="grid gap-4 md:auto-cols-fr md:grid-flow-col md:gap-6">
        {cars.length > 0 ? (
          <section className="space-y-2">
            <h3 className="font-semibold">Cars</h3>
            <ul className="m-0 list-none space-y-2 p-0">
              {cars.map((car) => (
                <li key={car.id} className="flex items-start gap-3">
                  <Swatch color={CAR_COLORS[car.index % CAR_COLORS.length]} />
                  <div className="min-w-0 break-words">
                    <p className="font-medium">{car.driver}&apos;s car</p>
                    {car.riders.length > 0 ? <p>With {list(car.riders)}</p> : null}
                    {car.route ? (
                      <p className="text-muted-foreground">
                        {car.route.from} to {car.route.to}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {transit.length > 0 ? (
          <section className="space-y-2">
            <h3 className="font-semibold">Commuters</h3>
            <ul className="m-0 list-none space-y-2 p-0">
              {transit.map((rider) => (
                <li key={rider.row.userId} className="flex items-start gap-3">
                  <Swatch
                    color={TRANSIT_COLORS[rider.index % TRANSIT_COLORS.length]}
                    // the map dashes a trip with no planned route
                    dashed={!rider.row.route || "error" in rider.row.route}
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium break-words">{rider.name}</p>
                    <Trip row={rider.row} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {noted.length > 0 ? (
          <section className="space-y-2">
            <h3 className="font-semibold">Travel notes</h3>
            <ul className="m-0 list-none space-y-1 p-0">
              {noted.map((person) => (
                <li key={person.id} className="break-words">
                  <span className="font-medium">{person.name}</span>
                  <span className="text-muted-foreground"> · {person.note}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      {unrecorded.length > 0 ? (
        <section className="space-y-2">
          <h3 className="font-semibold">No car or transit recorded</h3>
          <p className="text-muted-foreground break-words">
            {list(unrecorded.map((person) => person.name))}
          </p>
        </section>
      ) : null}
    </div>
  );
}
