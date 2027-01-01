"use server";

import type { RideDirection, TransitMode } from "@prisma/client";
import {
  assignPassengerAction,
  offerCarAction,
  recomputeRoutesAction,
  removeCarAction,
  unassignPassengerAction,
  updateCarAction,
  type PassengerPoint,
} from "@/app/actions/carpools";
import { clearTransitAction, setTransitAction } from "@/app/actions/hangout-transit";
import { runAs } from "@/lib/api-actor";
import {
  assignGuest,
  clearGuestTransit,
  findGuest,
  offerGuestCar,
  setGuestTransit,
  unassignGuest,
} from "@/lib/guest-rides";
import { getCurrentUser } from "@/lib/get-current-user";
import { prisma } from "@/lib/prisma";

export type RideChange =
  | { do: "offerCar"; userId: string; seats: number; address?: string }
  | { do: "updateCar"; carId: string; values: { seats: number; startAddress: string | null } }
  | { do: "removeCar"; carId: string }
  | {
      do: "assign";
      carId: string;
      userId: string;
      direction: RideDirection;
      point: PassengerPoint;
    }
  | { do: "unassign"; carId: string; userId: string; direction: RideDirection }
  | {
      do: "transit";
      userId: string;
      direction: RideDirection;
      values: {
        start?: string;
        startStopId?: string | null;
        destination?: string | null;
        mode?: TransitMode;
      };
    }
  | { do: "clearTransit"; userId: string; direction: RideDirection }
  | { do: "recompute" };

/**
 * An admin records or corrects how people travelled, including after the event. It runs the same
 * actions planning uses, as the admin API does: past events stay editable and nothing is posted.
 */
export async function correctRideAction(
  hangoutId: string,
  change: RideChange
): Promise<{ success: true } | { error: string }> {
  const admin = await getCurrentUser();
  if (admin?.role !== "ADMIN") return { error: "Forbidden: Admin access required" };

  // a guest has no account to act as, so their rides are written for them
  if ("userId" in change) {
    const guest = await findGuest(hangoutId, change.userId);
    // run as the admin all the same, so a finished hangout is re-routed like any correction
    if (guest)
      return runAs(admin, `edited by ${admin.name ?? admin.email}`, async () => {
        switch (change.do) {
          case "offerCar":
            return offerGuestCar(admin.id, hangoutId, guest.id, change.seats, change.address);
          case "assign":
            return assignGuest(admin.id, change.carId, guest.id, change.direction, change.point);
          case "unassign":
            return unassignGuest(admin.id, change.carId, guest.id, change.direction);
          case "transit":
            return setGuestTransit(admin.id, hangoutId, guest.id, change.direction, change.values);
          default:
            return clearGuestTransit(admin.id, hangoutId, guest.id, change.direction);
        }
      });
  }

  // offering a car and choosing transit are a person's own actions, so they run as that person
  const forThem =
    change.do === "offerCar" || change.do === "transit" || change.do === "clearTransit";
  const actor = forThem ? await prisma.user.findUnique({ where: { id: change.userId } }) : admin;
  if (!actor) return { error: "That member no longer exists." };

  return runAs(actor, `edited by ${admin.name ?? admin.email}`, async () => {
    switch (change.do) {
      case "offerCar":
        return offerCarAction(hangoutId, change.seats, change.address);
      case "updateCar":
        return updateCarAction(change.carId, change.values);
      case "removeCar":
        return removeCarAction(change.carId);
      case "assign":
        return assignPassengerAction(change.carId, change.userId, change.direction, change.point);
      case "unassign":
        return unassignPassengerAction(change.carId, change.userId, change.direction);
      case "transit":
        return setTransitAction(hangoutId, change.direction, change.values);
      case "clearTransit":
        return clearTransitAction(hangoutId, change.direction);
      case "recompute":
        return recomputeRoutesAction(hangoutId);
    }
  });
}
