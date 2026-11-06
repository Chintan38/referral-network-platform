-- Module: network (Phase 2)
-- Connections (Gives) with encrypted contact fields, asks, matches, introductions, chat
-- messages and Magic Ask guest queries.

-- CreateEnum
CREATE TYPE "connection_visibility" AS ENUM ('MATCHING', 'PRIVATE');

-- CreateEnum
CREATE TYPE "ask_urgency" AS ENUM ('LOW', 'NORMAL', 'HIGH');

-- CreateEnum
CREATE TYPE "ask_visibility" AS ENUM ('PUBLIC', 'NETWORK');

-- CreateEnum
CREATE TYPE "ask_status" AS ENUM ('OPEN', 'MATCHED', 'CLOSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ask_source" AS ENUM ('DIRECT', 'MAGIC_ASK');

-- CreateEnum
CREATE TYPE "match_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "introduction_status" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "intro_outcome" AS ENUM ('INTRO_DONE', 'BUSINESS_CLOSED', 'NO_RESULT');

-- CreateTable
CREATE TABLE "connections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "seniority_level_id" UUID NOT NULL,
    "years_known" INTEGER,
    "relationship_strength" INTEGER NOT NULL DEFAULT 3,
    "notes" TEXT,
    "visibility" "connection_visibility" NOT NULL DEFAULT 'MATCHING',
    "contact_name_enc" TEXT,
    "contact_phone_enc" TEXT,
    "consent_recorded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

CONSTRAINT "connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asker_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID,
    "min_seniority_level_id" UUID,
    "purpose" TEXT NOT NULL,
    "urgency" "ask_urgency" NOT NULL DEFAULT 'NORMAL',
    "budget" INTEGER,
    "visibility" "ask_visibility" NOT NULL DEFAULT 'NETWORK',
    "status" "ask_status" NOT NULL DEFAULT 'OPEN',
    "source" "ask_source" NOT NULL DEFAULT 'DIRECT',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "last_matched_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

CONSTRAINT "asks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ask_matches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ask_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "holder_id" UUID NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "status" "match_status" NOT NULL DEFAULT 'PENDING',
    "notified_at" TIMESTAMPTZ(3),
    "responded_at" TIMESTAMPTZ(3),
    "decline_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

CONSTRAINT "ask_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "introductions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ask_id" UUID NOT NULL,
    "match_id" UUID NOT NULL,
    "asker_id" UUID NOT NULL,
    "holder_id" UUID NOT NULL,
    "status" "introduction_status" NOT NULL DEFAULT 'ACTIVE',
    "asker_outcome" "intro_outcome",
    "asker_deal_value" INTEGER,
    "asker_feedback" TEXT,
    "asker_outcome_at" TIMESTAMPTZ(3),
    "holder_outcome" "intro_outcome",
    "holder_deal_value" INTEGER,
    "holder_feedback" TEXT,
    "holder_outcome_at" TIMESTAMPTZ(3),
    "last_message_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

CONSTRAINT "introductions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "introduction_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_queries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "token_hash" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID,
    "min_seniority_level_id" UUID,
    "match_count" INTEGER NOT NULL,
    "claimed_by_id" UUID,
    "claimed_at" TIMESTAMPTZ(3),
    "ask_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

CONSTRAINT "guest_queries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "connections_company_id_department_id_idx" ON "connections"("company_id", "department_id");

-- CreateIndex
CREATE INDEX "connections_owner_id_idx" ON "connections"("owner_id");

-- CreateIndex
CREATE INDEX "asks_status_expires_at_idx" ON "asks"("status", "expires_at");

-- CreateIndex
CREATE INDEX "asks_asker_id_status_idx" ON "asks"("asker_id", "status");

-- CreateIndex
CREATE INDEX "asks_company_id_idx" ON "asks"("company_id");

-- CreateIndex
CREATE INDEX "asks_visibility_status_created_at_idx" ON "asks"("visibility", "status", "created_at");

-- CreateIndex
CREATE INDEX "ask_matches_holder_id_status_idx" ON "ask_matches"("holder_id", "status");

-- CreateIndex
CREATE INDEX "ask_matches_connection_id_idx" ON "ask_matches"("connection_id");

-- CreateIndex
CREATE UNIQUE INDEX "ask_matches_ask_id_holder_id_key" ON "ask_matches"("ask_id", "holder_id");

-- CreateIndex
CREATE UNIQUE INDEX "introductions_match_id_key" ON "introductions"("match_id");

-- CreateIndex
CREATE INDEX "introductions_asker_id_status_idx" ON "introductions"("asker_id", "status");

-- CreateIndex
CREATE INDEX "introductions_holder_id_status_idx" ON "introductions"("holder_id", "status");

-- CreateIndex
CREATE INDEX "introductions_ask_id_idx" ON "introductions"("ask_id");

-- CreateIndex
CREATE INDEX "messages_introduction_id_created_at_idx" ON "messages"("introduction_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_sender_id_idx" ON "messages"("sender_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_queries_token_hash_key" ON "guest_queries"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "guest_queries_ask_id_key" ON "guest_queries"("ask_id");

-- CreateIndex
CREATE INDEX "guest_queries_claimed_by_id_idx" ON "guest_queries"("claimed_by_id");

-- CreateIndex
CREATE INDEX "guest_queries_expires_at_idx" ON "guest_queries"("expires_at");

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_seniority_level_id_fkey" FOREIGN KEY ("seniority_level_id") REFERENCES "seniority_levels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asks" ADD CONSTRAINT "asks_asker_id_fkey" FOREIGN KEY ("asker_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asks" ADD CONSTRAINT "asks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asks" ADD CONSTRAINT "asks_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asks" ADD CONSTRAINT "asks_min_seniority_level_id_fkey" FOREIGN KEY ("min_seniority_level_id") REFERENCES "seniority_levels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ask_matches" ADD CONSTRAINT "ask_matches_ask_id_fkey" FOREIGN KEY ("ask_id") REFERENCES "asks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ask_matches" ADD CONSTRAINT "ask_matches_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ask_matches" ADD CONSTRAINT "ask_matches_holder_id_fkey" FOREIGN KEY ("holder_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "introductions" ADD CONSTRAINT "introductions_ask_id_fkey" FOREIGN KEY ("ask_id") REFERENCES "asks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "introductions" ADD CONSTRAINT "introductions_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "ask_matches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "introductions" ADD CONSTRAINT "introductions_asker_id_fkey" FOREIGN KEY ("asker_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "introductions" ADD CONSTRAINT "introductions_holder_id_fkey" FOREIGN KEY ("holder_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_introduction_id_fkey" FOREIGN KEY ("introduction_id") REFERENCES "introductions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_queries" ADD CONSTRAINT "guest_queries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_queries" ADD CONSTRAINT "guest_queries_claimed_by_id_fkey" FOREIGN KEY ("claimed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_queries" ADD CONSTRAINT "guest_queries_ask_id_fkey" FOREIGN KEY ("ask_id") REFERENCES "asks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written: value checks.
ALTER TABLE "connections" ADD CONSTRAINT "connections_relationship_strength_check" CHECK ("relationship_strength" BETWEEN 1 AND 5);
ALTER TABLE "connections" ADD CONSTRAINT "connections_years_known_check" CHECK ("years_known" IS NULL OR "years_known" BETWEEN 0 AND 80);
ALTER TABLE "asks" ADD CONSTRAINT "asks_budget_check" CHECK ("budget" IS NULL OR "budget" >= 0);
ALTER TABLE "messages" ADD CONSTRAINT "messages_body_length_check" CHECK (char_length("body") BETWEEN 1 AND 4000);
ALTER TABLE "introductions" ADD CONSTRAINT "introductions_deal_values_check" CHECK (("asker_deal_value" IS NULL OR "asker_deal_value" >= 0) AND ("holder_deal_value" IS NULL OR "holder_deal_value" >= 0));
