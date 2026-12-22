-- AlterTable
ALTER TABLE "bucket_items" ADD COLUMN "coverFileId" TEXT,
ADD COLUMN "discordMessageUrl" TEXT;

-- CreateTable
CREATE TABLE "hangout_events" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hangoutId" TEXT NOT NULL,
    "actorId" TEXT,

    CONSTRAINT "hangout_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hangout_guests" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hangoutId" TEXT NOT NULL,

    CONSTRAINT "hangout_guests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hangout_events_hangoutId_at_idx" ON "hangout_events"("hangoutId", "at");

-- CreateIndex
CREATE INDEX "hangout_guests_hangoutId_idx" ON "hangout_guests"("hangoutId");

-- AddForeignKey
ALTER TABLE "hangout_events" ADD CONSTRAINT "hangout_events_hangoutId_fkey" FOREIGN KEY ("hangoutId") REFERENCES "hangouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hangout_events" ADD CONSTRAINT "hangout_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hangout_guests" ADD CONSTRAINT "hangout_guests_hangoutId_fkey" FOREIGN KEY ("hangoutId") REFERENCES "hangouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security, as on the other hangout tables: only the app's own database role reaches them.
ALTER TABLE public."hangout_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."hangout_guests" ENABLE ROW LEVEL SECURITY;
