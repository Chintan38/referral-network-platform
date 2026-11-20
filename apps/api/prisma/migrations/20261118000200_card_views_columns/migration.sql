-- Every table carries updated_at and deleted_at (see the contract tests).
ALTER TABLE "card_views" ADD COLUMN "deleted_at" TIMESTAMPTZ(3),
ADD COLUMN "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
