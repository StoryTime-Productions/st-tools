"use client";

import { useState } from "react";
import { Carpools, RecomputeRoutes } from "@/app/hub/hangouts/[hangoutId]/_components/carpools";
import {
  correcting,
  RideActionsContext,
} from "@/app/hub/hangouts/[hangoutId]/_components/ride-actions";
import { Label } from "@/components/ui/label";

type CarpoolsProps = React.ComponentProps<typeof Carpools>;

/** The planning carpool builder for a finished event: an admin picks whose ride they are adding. */
export function PastRides({
  people,
  ...props
}: Omit<CarpoolsProps, "viewer" | "readOnly" | "whose"> & {
  /** Everyone who came, with their saved home. */
  people: { userId: string; name: string; homeAddress: string | null }[];
}) {
  const [picked, setPicked] = useState("");
  // start with someone there is something to add for
  const drivers = new Set(props.cars.map((car) => car.driver.userId));
  const person =
    people.find((one) => one.userId === picked) ??
    people.find((one) => !drivers.has(one.userId)) ??
    people[0];

  if (!person)
    return <p className="text-muted-foreground text-sm">Add who came first, then their rides.</p>;

  return (
    <RideActionsContext.Provider value={correcting(props.hangoutId, person.userId)}>
      <div className="space-y-4">
        {props.cars.length > 0 ? (
          <div className="flex justify-end">
            <RecomputeRoutes hangoutId={props.hangoutId} />
          </div>
        ) : null}
        <Carpools
          {...props}
          whose={person.name}
          picker={
            <div className="flex max-w-xs flex-col gap-1">
              <Label htmlFor="ride-for" className="text-xs">
                Adding a car or transit for
              </Label>
              <select
                id="ride-for"
                className="border-input bg-background min-h-9 rounded-md border px-3 text-sm max-sm:min-h-11"
                value={person.userId}
                onChange={(event) => setPicked(event.target.value)}
              >
                {people.map((one) => (
                  <option key={one.userId} value={one.userId}>
                    {one.name}
                  </option>
                ))}
              </select>
            </div>
          }
          viewer={{
            id: person.userId,
            isAdmin: true,
            going: true,
            homeAddress: person.homeAddress,
          }}
        />
      </div>
    </RideActionsContext.Provider>
  );
}
