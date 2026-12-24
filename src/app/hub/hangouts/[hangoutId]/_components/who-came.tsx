import { Fragment } from "react";
import { Car, Footprints } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { RouteStrip } from "@/components/transit/line-badge";
import type { Guest, TripLine, WhoCame } from "@/lib/who-came";

const list = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

function Trip({ line }: { line: TripLine }) {
  switch (line.kind) {
    case "drove":
      return (
        <span className="inline-flex items-center gap-1.5">
          <Car className="size-4" aria-hidden="true" />
          Drove{line.passengers.length > 0 ? ` · with ${list(line.passengers)}` : ""}
        </span>
      );
    case "rode":
      return (
        <span className="inline-flex items-center gap-1.5">
          <Car className="size-4" aria-hidden="true" />
          Rode with {line.driver}
        </span>
      );
    case "transit": {
      const { route, mode } = line.row;
      if (route && !("error" in route))
        return (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <RouteStrip legs={route.legs} />
            <span className="text-muted-foreground">{route.minutes} min</span>
          </span>
        );
      return <span>{mode === "UBER" ? "Uber" : "Public transit"}</span>;
    }
    case "none":
      return <span className="text-muted-foreground">Not recorded</span>;
  }
}

function GuestLine({ guest, of }: { guest: Guest; of?: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium break-words">{guest.name}</span>
      <Badge variant="outline" className="border-dashed font-normal">
        {of ? `Guest of ${of}` : "Guest"}
      </Badge>
      {guest.rodeWith ? (
        <span className="text-muted-foreground">Rode in {guest.rodeWith}&apos;s car</span>
      ) : null}
      {guest.note ? <span className="text-muted-foreground">{guest.note}</span> : null}
    </li>
  );
}

/** Who was there, person by person: how each member got there and home, and the guests they brought. */
export function WhoCameList({ data }: { data: WhoCame }) {
  const { rows, otherGuests, headcount } = data;
  // an imported event has no trips at all: say so once instead of under every name
  const noTrips =
    rows.length > 0 &&
    rows.every((row) => row.there.kind === "none" && row.back.kind === "none" && !row.note);
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        {headcount.members} {headcount.members === 1 ? "member" : "members"}
        {headcount.guests > 0
          ? ` · ${headcount.guests} ${headcount.guests === 1 ? "guest" : "guests"}`
          : ""}
      </p>
      {noTrips ? (
        <p className="text-muted-foreground">No trips were recorded for this one.</p>
      ) : null}
      <ul className="m-0 list-none divide-y p-0">
        {rows.map((row) => {
          const nothing = row.there.kind === "none" && row.back.kind === "none";
          // A note stands in for a trip that was not recorded; beside two recorded trips it is its own row.
          const lines = [
            ["There", row.there],
            ["Home", row.back],
          ] as const;
          return (
            <li key={row.userId} className="space-y-2 py-3 first:pt-0 last:pb-0">
              <p className="font-medium break-words">{row.name}</p>
              {nothing && !row.note ? (
                noTrips ? null : (
                  <p className="text-muted-foreground">No trip recorded</p>
                )
              ) : nothing ? (
                <p className="inline-flex items-center gap-1.5 break-words">
                  <Footprints className="size-4 shrink-0" aria-hidden="true" />
                  {row.note}
                </p>
              ) : (
                <dl className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
                  {lines.map(([label, line]) => (
                    <Fragment key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd>
                        {line.kind === "none" && row.note ? (
                          <span className="break-words">{row.note}</span>
                        ) : (
                          <Trip line={line} />
                        )}
                      </dd>
                    </Fragment>
                  ))}
                  {row.there.kind !== "none" && row.back.kind !== "none" && row.note ? (
                    <>
                      <dt className="text-muted-foreground">Note</dt>
                      <dd className="break-words">{row.note}</dd>
                    </>
                  ) : null}
                </dl>
              )}
              {row.guests.length > 0 ? (
                <ul className="border-muted-foreground/40 mt-1 mb-0 list-none space-y-1.5 border-l-2 border-dashed p-0 pl-3">
                  {row.guests.map((guest) => (
                    <GuestLine key={guest.id} guest={guest} of={row.name} />
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {otherGuests.length > 0 ? (
        <ul className="mt-3 mb-0 list-none space-y-1.5 border-t p-0 pt-3">
          {otherGuests.map((guest) => (
            <GuestLine key={guest.id} guest={guest} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
