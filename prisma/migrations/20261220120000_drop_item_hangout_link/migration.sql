-- The item-to-hangout link now lives on hangouts.bucketItemId (backfilled in 20261220110000), so the one-to-one
-- column on bucket_items goes away.
ALTER TABLE "bucket_items" DROP CONSTRAINT "bucket_items_hangoutId_fkey";
DROP INDEX "bucket_items_hangoutId_key";
ALTER TABLE "bucket_items" DROP COLUMN "hangoutId";
