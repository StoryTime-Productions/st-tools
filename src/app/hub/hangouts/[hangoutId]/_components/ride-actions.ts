"use client";

import { createContext, useContext } from "react";
import {
  assignPassengerAction,
  offerCarAction,
  recomputeRoutesAction,
  removeCarAction,
  unassignPassengerAction,
  updateCarAction,
} from "@/app/actions/carpools";
import { correctRideAction } from "@/app/actions/correct-rides";
import { clearTransitAction, setTransitAction } from "@/app/actions/hangout-transit";

const planning = {
  offerCar: (...args: Parameters<typeof offerCarAction>) => offerCarAction(...args),
  updateCar: (...args: Parameters<typeof updateCarAction>) => updateCarAction(...args),
  removeCar: (...args: Parameters<typeof removeCarAction>) => removeCarAction(...args),
  assign: (...args: Parameters<typeof assignPassengerAction>) => assignPassengerAction(...args),
  unassign: (...args: Parameters<typeof unassignPassengerAction>) =>
    unassignPassengerAction(...args),
  recompute: (...args: Parameters<typeof recomputeRoutesAction>) => recomputeRoutesAction(...args),
  setTransit: (...args: Parameters<typeof setTransitAction>) => setTransitAction(...args),
  clearTransit: (...args: Parameters<typeof clearTransitAction>) => clearTransitAction(...args),
};

export type RideActions = typeof planning;

/** The same actions for an admin filling in an event, on behalf of `userId` where it is personal. */
export const correcting = (hangoutId: string, userId: string): RideActions => {
  const run = (change: Parameters<typeof correctRideAction>[1]) =>
    correctRideAction(hangoutId, change);
  return {
    offerCar: (_, seats, address) => run({ do: "offerCar", userId, seats, address }),
    updateCar: (carId, values) => run({ do: "updateCar", carId, values }),
    removeCar: (carId) => run({ do: "removeCar", carId }),
    assign: (carId, rider, direction, point) =>
      run({ do: "assign", carId, userId: rider, direction, point }),
    unassign: (carId, rider, direction) => run({ do: "unassign", carId, userId: rider, direction }),
    recompute: () => run({ do: "recompute" }),
    setTransit: (_, direction, values) => run({ do: "transit", userId, direction, values }),
    clearTransit: (_, direction) => run({ do: "clearTransit", userId, direction }),
  };
};

/** Planning uses the members' own actions; a finished event swaps in the admin's. */
export const RideActionsContext = createContext<RideActions>(planning);
export const useRideActions = () => useContext(RideActionsContext);
