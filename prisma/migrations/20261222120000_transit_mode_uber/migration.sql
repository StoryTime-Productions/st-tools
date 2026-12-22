-- CreateEnum
CREATE TYPE "TransitMode" AS ENUM ('TRANSIT', 'UBER');

-- AlterTable
ALTER TABLE "hangout_transit" ADD COLUMN "mode" "TransitMode" NOT NULL DEFAULT 'TRANSIT';
