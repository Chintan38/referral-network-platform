-- Phase 6 D-G: theme editor drafts and overrides, theme versions, order tracking, NFC taps.
-- AlterTable
ALTER TABLE "card_orders" ADD COLUMN     "admin_note" TEXT,
ADD COLUMN     "history" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "organization" JSONB;

-- AlterTable
ALTER TABLE "card_templates" ADD COLUMN     "edited" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "cards" ADD COLUMN     "theme_draft" JSONB,
ADD COLUMN     "theme_draft_at" TIMESTAMPTZ(3),
ADD COLUMN     "theme_override" JSONB;

-- AlterTable
ALTER TABLE "nfc_cards" ADD COLUMN     "last_tap_at" TIMESTAMPTZ(3),
ADD COLUMN     "tap_count" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "card_template_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "template_id" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "demo_content" JSONB NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "card_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "card_template_versions_template_id_created_at_idx" ON "card_template_versions"("template_id", "created_at");

-- AddForeignKey
ALTER TABLE "card_template_versions" ADD CONSTRAINT "card_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "card_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;
