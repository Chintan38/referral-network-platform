-- Module: network
-- Connections gain the person's designation, company location, address, plant or branch and a
-- business category; department and level become optional.
-- Asks can target a business category and a city instead of (or as well as) a company.
-- Urgency becomes a level from 1 to 5 (existing LOW/NORMAL/HIGH map to 2/3/4).
-- The budget is removed: the platform is free and members earn points for referrals.

-- AlterTable
ALTER TABLE "connections" ADD COLUMN     "address" TEXT,
ADD COLUMN     "branch" TEXT,
ADD COLUMN     "category_id" UUID,
ADD COLUMN     "city_id" UUID,
ADD COLUMN     "designation" TEXT,
ALTER COLUMN "department_id" DROP NOT NULL,
ALTER COLUMN "seniority_level_id" DROP NOT NULL;

-- AlterTable: urgency as 1..5, keeping the meaning of existing values
ALTER TABLE "asks" ADD COLUMN     "urgency_level" INTEGER NOT NULL DEFAULT 3;
UPDATE "asks" SET "urgency_level" = CASE "urgency"
    WHEN 'LOW' THEN 2
    WHEN 'HIGH' THEN 4
    ELSE 3
END;
ALTER TABLE "asks" DROP COLUMN "urgency";
ALTER TABLE "asks" RENAME COLUMN "urgency_level" TO "urgency";
ALTER TABLE "asks" ADD CONSTRAINT "asks_urgency_range" CHECK ("urgency" BETWEEN 1 AND 5);

-- DropEnum
DROP TYPE "ask_urgency";

-- AlterTable
ALTER TABLE "asks" DROP COLUMN "budget",
ADD COLUMN     "category_id" UUID,
ADD COLUMN     "city_id" UUID,
ALTER COLUMN "company_id" DROP NOT NULL;
ALTER TABLE "asks" ADD CONSTRAINT "asks_company_or_category" CHECK ("company_id" IS NOT NULL OR "category_id" IS NOT NULL);

-- CreateIndex
CREATE INDEX "asks_category_id_idx" ON "asks"("category_id");

-- CreateIndex
CREATE INDEX "connections_category_id_idx" ON "connections"("category_id");

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "business_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asks" ADD CONSTRAINT "asks_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "business_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asks" ADD CONSTRAINT "asks_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
