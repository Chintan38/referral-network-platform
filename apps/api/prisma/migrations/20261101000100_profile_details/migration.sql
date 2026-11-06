-- Module: core (Phase 2)
-- Profile details: designation, city, bio, optional phone, languages, leaderboard opt-out and
-- the email notification preference.

ALTER TABLE "profiles" ADD COLUMN     "bio" TEXT,
ADD COLUMN     "city_id" UUID,
ADD COLUMN     "designation" TEXT,
ADD COLUMN     "email_notifications" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "leaderboard_opt_out" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "phone" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "profiles_phone_key" ON "profiles"("phone");

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

