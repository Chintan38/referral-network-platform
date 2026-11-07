-- Module: testimonials (Phase 4)
-- One testimonial per introduction, written by the asker, shown after the holder approves.

-- CreateEnum
CREATE TYPE "testimonial_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "testimonials" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "introduction_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "deal_value" INTEGER,
    "status" "testimonial_status" NOT NULL DEFAULT 'PENDING',
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "approved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "testimonials_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "testimonials_rating_range" CHECK ("rating" BETWEEN 1 AND 5),
    CONSTRAINT "testimonials_deal_value_positive" CHECK ("deal_value" IS NULL OR "deal_value" >= 0),
    CONSTRAINT "testimonials_not_self" CHECK ("author_id" <> "subject_id"),
    CONSTRAINT "testimonials_featured_approved" CHECK (NOT "featured" OR "status" = 'APPROVED')
);

-- CreateIndex
CREATE UNIQUE INDEX "testimonials_introduction_id_key" ON "testimonials"("introduction_id");

-- CreateIndex
CREATE INDEX "testimonials_subject_id_status_idx" ON "testimonials"("subject_id", "status");

-- CreateIndex
CREATE INDEX "testimonials_author_id_idx" ON "testimonials"("author_id");

-- CreateIndex
CREATE INDEX "testimonials_featured_status_idx" ON "testimonials"("featured", "status");

-- AddForeignKey
ALTER TABLE "testimonials" ADD CONSTRAINT "testimonials_introduction_id_fkey" FOREIGN KEY ("introduction_id") REFERENCES "introductions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "testimonials" ADD CONSTRAINT "testimonials_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "testimonials" ADD CONSTRAINT "testimonials_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
