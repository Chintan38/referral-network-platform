-- Module: network
-- Opt-in listing of connections on the public Browse page. listed_at is when the owner listed
-- the contact and confirmed the contact agreed; public_name is the name they chose to show.
-- A listed connection always has a public name.

-- AlterTable
ALTER TABLE "connections" ADD COLUMN     "listed_at" TIMESTAMPTZ(3),
ADD COLUMN     "public_name" TEXT;

ALTER TABLE "connections" ADD CONSTRAINT "connections_listed_has_name"
    CHECK ("listed_at" IS NULL OR "public_name" IS NOT NULL);

-- CreateIndex
CREATE INDEX "connections_listed_at_idx" ON "connections"("listed_at");
