-- Phase 8 part 3: ads behind a feature flag (the ads module is off by default).
-- CreateEnum
CREATE TYPE "ad_status" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED');

-- CreateEnum
CREATE TYPE "ad_pricing" AS ENUM ('FLAT', 'CPM', 'CPC');

-- CreateTable
CREATE TABLE "ad_advertisers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "contact_name" TEXT,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "gstin" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ad_advertisers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_placements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "max_ads" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ad_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "advertiser_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "image_file_id" UUID,
    "target_url" TEXT NOT NULL,
    "cta_label" TEXT NOT NULL DEFAULT 'Learn more',
    "placements" JSONB NOT NULL DEFAULT '[]',
    "targeting" JSONB NOT NULL,
    "status" "ad_status" NOT NULL DEFAULT 'DRAFT',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3),
    "weight" INTEGER NOT NULL DEFAULT 1,
    "frequency_cap" INTEGER NOT NULL DEFAULT 3,
    "pricing" "ad_pricing" NOT NULL DEFAULT 'FLAT',
    "rate_paise" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_daily_stats" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ad_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "placement" TEXT NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ad_daily_stats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ad_placements_key_key" ON "ad_placements"("key");

-- CreateIndex
CREATE INDEX "ads_status_starts_at_idx" ON "ads"("status", "starts_at");

-- CreateIndex
CREATE INDEX "ad_daily_stats_date_idx" ON "ad_daily_stats"("date");

-- CreateIndex
CREATE UNIQUE INDEX "ad_daily_stats_ad_id_date_placement_key" ON "ad_daily_stats"("ad_id", "date", "placement");

-- AddForeignKey
ALTER TABLE "ads" ADD CONSTRAINT "ads_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "ad_advertisers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_daily_stats" ADD CONSTRAINT "ad_daily_stats_ad_id_fkey" FOREIGN KEY ("ad_id") REFERENCES "ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ads" ADD CONSTRAINT "ads_numbers_check" CHECK (
  "weight" BETWEEN 1 AND 10 AND "frequency_cap" BETWEEN 1 AND 100 AND "rate_paise" >= 0
  AND ("ends_at" IS NULL OR "ends_at" > "starts_at")
);
ALTER TABLE "ad_daily_stats" ADD CONSTRAINT "ad_daily_stats_counts_check" CHECK ("impressions" >= 0 AND "clicks" >= 0);

INSERT INTO "ad_placements" ("key", "name", "description", "max_ads") VALUES
  ('dashboard', 'Member dashboard', 'Below the numbers on each member''s dashboard', 1),
  ('asks-search', 'Public Ask search', 'Between results of the public Ask search', 1),
  ('browse', 'Browse people', 'On the Browse page for members and guests', 1);
