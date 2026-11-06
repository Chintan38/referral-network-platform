-- Module: profiles (Phase 2)
-- Social links of people and companies with public or after-connect visibility.

-- CreateEnum
CREATE TYPE "social_platform" AS ENUM ('LINKEDIN', 'FACEBOOK', 'INSTAGRAM', 'YOUTUBE', 'X', 'WEBSITE', 'WHATSAPP_BUSINESS', 'GOOGLE_MAPS');

-- CreateEnum
CREATE TYPE "link_visibility" AS ENUM ('PUBLIC', 'AFTER_CONNECT');

-- CreateTable
CREATE TABLE "social_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_type" TEXT NOT NULL,
    "owner_id" UUID NOT NULL,
    "platform" "social_platform" NOT NULL,
    "url" TEXT NOT NULL,
    "visibility" "link_visibility" NOT NULL DEFAULT 'PUBLIC',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

CONSTRAINT "social_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "social_links_owner_id_idx" ON "social_links"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_links_owner_type_owner_id_platform_key" ON "social_links"("owner_type", "owner_id", "platform");
