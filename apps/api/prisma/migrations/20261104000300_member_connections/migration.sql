-- Module: profiles
-- Member-to-member connection requests. One row per pair of members (user_low_id is the
-- smaller id), so two members can never have two requests between them.

-- CreateEnum
CREATE TYPE "member_connection_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- CreateTable
CREATE TABLE "member_connections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requester_id" UUID NOT NULL,
    "addressee_id" UUID NOT NULL,
    "user_low_id" UUID NOT NULL,
    "user_high_id" UUID NOT NULL,
    "status" "member_connection_status" NOT NULL DEFAULT 'PENDING',
    "message" TEXT,
    "responded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "member_connections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "member_connections_not_self" CHECK ("requester_id" <> "addressee_id"),
    CONSTRAINT "member_connections_pair_order" CHECK (
        "user_low_id" < "user_high_id"
        AND "user_low_id" IN ("requester_id", "addressee_id")
        AND "user_high_id" IN ("requester_id", "addressee_id")
    )
);

-- CreateIndex
CREATE INDEX "member_connections_addressee_id_status_idx" ON "member_connections"("addressee_id", "status");

-- CreateIndex
CREATE INDEX "member_connections_requester_id_status_idx" ON "member_connections"("requester_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "member_connections_user_low_id_user_high_id_key" ON "member_connections"("user_low_id", "user_high_id");

-- AddForeignKey
ALTER TABLE "member_connections" ADD CONSTRAINT "member_connections_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_connections" ADD CONSTRAINT "member_connections_addressee_id_fkey" FOREIGN KEY ("addressee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
