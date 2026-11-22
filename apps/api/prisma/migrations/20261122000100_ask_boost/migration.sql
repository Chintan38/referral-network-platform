-- Boosted asks reach more members and are listed first until boosted_until.
ALTER TABLE "asks" ADD COLUMN "boosted_until" TIMESTAMPTZ(3);

CREATE INDEX "asks_boosted_until_idx" ON "asks"("boosted_until") WHERE "boosted_until" IS NOT NULL;
