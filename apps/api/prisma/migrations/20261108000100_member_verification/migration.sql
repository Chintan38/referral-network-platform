-- Module: core (Phase 5)
-- Admins mark members as verified (identity, business or GST checked).

-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "verified_at" TIMESTAMPTZ(3),
ADD COLUMN     "verified_by_id" UUID;
