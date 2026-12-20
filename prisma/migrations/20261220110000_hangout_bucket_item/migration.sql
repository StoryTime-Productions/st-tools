-- AlterTable
ALTER TABLE "hangouts" ADD COLUMN "bucketItemId" TEXT;

-- Existing links: each item's current hangout points back at the item.
UPDATE "hangouts" SET "bucketItemId" = "bucket_items"."id" FROM "bucket_items" WHERE "bucket_items"."hangoutId" = "hangouts"."id";

-- CreateIndex
CREATE INDEX "hangouts_bucketItemId_idx" ON "hangouts"("bucketItemId");

-- AddForeignKey
ALTER TABLE "hangouts" ADD CONSTRAINT "hangouts_bucketItemId_fkey" FOREIGN KEY ("bucketItemId") REFERENCES "bucket_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
