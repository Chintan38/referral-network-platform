-- Module: points (Phase 4)
-- Append-only points ledger. Totals are sums; reversals are new rows.

-- CreateTable
CREATE TABLE "points_ledger" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "rule" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "counterpart_id" UUID,
    "source_type" TEXT,
    "source_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "note" TEXT,
    "created_by_id" UUID,
    "reversal_of_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "points_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "points_ledger_idempotency_key_key" ON "points_ledger"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "points_ledger_reversal_of_id_key" ON "points_ledger"("reversal_of_id");

-- CreateIndex
CREATE INDEX "points_ledger_user_id_created_at_idx" ON "points_ledger"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "points_ledger_created_at_idx" ON "points_ledger"("created_at");

-- CreateIndex
CREATE INDEX "points_ledger_user_id_counterpart_id_created_at_idx" ON "points_ledger"("user_id", "counterpart_id", "created_at");

-- AddForeignKey
ALTER TABLE "points_ledger" ADD CONSTRAINT "points_ledger_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_ledger" ADD CONSTRAINT "points_ledger_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "points_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only, like audit_logs.
-- (Triggers are not managed by the Prisma schema and do not cause schema drift.)
CREATE FUNCTION "points_ledger_prevent_change"() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'points_ledger is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "points_ledger_append_only"
    BEFORE UPDATE OR DELETE ON "points_ledger"
    FOR EACH ROW EXECUTE FUNCTION "points_ledger_prevent_change"();
