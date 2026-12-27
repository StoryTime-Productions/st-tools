-- A guest can drive, be picked up, or take transit, the same as a member.
ALTER TABLE "hangout_cars" ALTER COLUMN "driverId" DROP NOT NULL;
ALTER TABLE "hangout_cars" ADD COLUMN "driverGuestId" TEXT;
ALTER TABLE "hangout_passengers" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "hangout_passengers" ADD COLUMN "guestId" TEXT;
ALTER TABLE "hangout_transit" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "hangout_transit" ADD COLUMN "guestId" TEXT;

ALTER TABLE "hangout_cars" ADD CONSTRAINT "hangout_cars_one_driver"
  CHECK (num_nonnulls("driverId", "driverGuestId") = 1);
ALTER TABLE "hangout_passengers" ADD CONSTRAINT "hangout_passengers_one_person"
  CHECK (num_nonnulls("userId", "guestId") = 1);
ALTER TABLE "hangout_transit" ADD CONSTRAINT "hangout_transit_one_person"
  CHECK (num_nonnulls("userId", "guestId") = 1);

CREATE UNIQUE INDEX "hangout_cars_driverGuestId_key" ON "hangout_cars"("driverGuestId");
CREATE UNIQUE INDEX "hangout_passengers_guestId_direction_key" ON "hangout_passengers"("guestId", "direction");
CREATE UNIQUE INDEX "hangout_transit_guestId_direction_key" ON "hangout_transit"("guestId", "direction");

ALTER TABLE "hangout_cars" ADD CONSTRAINT "hangout_cars_driverGuestId_fkey"
  FOREIGN KEY ("driverGuestId") REFERENCES "hangout_guests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hangout_passengers" ADD CONSTRAINT "hangout_passengers_guestId_fkey"
  FOREIGN KEY ("guestId") REFERENCES "hangout_guests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hangout_transit" ADD CONSTRAINT "hangout_transit_guestId_fkey"
  FOREIGN KEY ("guestId") REFERENCES "hangout_guests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
