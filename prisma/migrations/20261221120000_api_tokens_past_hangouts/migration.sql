-- CreateTable
CREATE TABLE "api_tokens" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "scopes" TEXT[],
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,

    CONSTRAINT "api_tokens_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "hangouts" ADD COLUMN "backfilledAt" TIMESTAMP(3),
ADD COLUMN "apiTokenId" TEXT,
ADD COLUMN "backfillKey" TEXT;

-- AlterTable
ALTER TABLE "hangout_attendees" ADD COLUMN "commute" TEXT;

-- AlterTable
ALTER TABLE "hangout_guests" ADD COLUMN "commute" TEXT,
ADD COLUMN "plusOneOfId" TEXT,
ADD COLUMN "carId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "api_tokens_tokenHash_key" ON "api_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "api_tokens_userId_idx" ON "api_tokens"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "hangouts_apiTokenId_backfillKey_key" ON "hangouts"("apiTokenId", "backfillKey");

-- AddForeignKey
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hangouts" ADD CONSTRAINT "hangouts_apiTokenId_fkey" FOREIGN KEY ("apiTokenId") REFERENCES "api_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hangout_guests" ADD CONSTRAINT "hangout_guests_plusOneOfId_fkey" FOREIGN KEY ("plusOneOfId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hangout_guests" ADD CONSTRAINT "hangout_guests_carId_fkey" FOREIGN KEY ("carId") REFERENCES "hangout_cars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Token hashes must never be readable through the public API.
ALTER TABLE public."api_tokens" ENABLE ROW LEVEL SECURITY;
