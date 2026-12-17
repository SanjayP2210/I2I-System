-- Phase 6a: year-end closing (docs/17). Year states, the close and its frozen closing figures, the year lock on both ledgers,
-- the reserves ledger and its mapping, permissions.

-- AlterTable
ALTER TABLE "sys_fy" ADD COLUMN     "close_state" TEXT NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "acc_ledger_mapping" ADD COLUMN     "reserves_ledger_id" UUID;

-- CreateTable
CREATE TABLE "acc_year_close" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "next_fy_code" TEXT NOT NULL,
    "year_end" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SOFT',
    "remarks" TEXT,
    "checks" JSONB,
    "acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "reason" TEXT,
    "prior_locked_until" DATE,
    "reopened_by" UUID,
    "reopened_at" TIMESTAMP(3),
    "reopen_reason" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_year_close_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_year_close_branch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "year_close_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "income" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "expense" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "result" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "stock_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "voucher_id" UUID,
    "voucher_no" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_year_close_branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_year_close_ledger" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "year_close_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "ledger_id" UUID NOT NULL,
    "closing" DECIMAL(18,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_year_close_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_year_close_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "year_close_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "due_date" DATE,
    "outstanding" DECIMAL(18,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_year_close_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_year_close_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "year_close_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "location_id" UUID,
    "stock_type" TEXT NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_year_close_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_year_close_layer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "year_close_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_year_close_layer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "acc_year_close_tenant_id_fy_code_status_idx" ON "acc_year_close"("tenant_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_year_close_branch_branch_id_idx" ON "acc_year_close_branch"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_year_close_branch_year_close_id_branch_id_key" ON "acc_year_close_branch"("year_close_id", "branch_id");

-- CreateIndex
CREATE INDEX "acc_year_close_ledger_branch_id_idx" ON "acc_year_close_ledger"("branch_id");

-- CreateIndex
CREATE INDEX "acc_year_close_ledger_ledger_id_idx" ON "acc_year_close_ledger"("ledger_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_year_close_ledger_year_close_id_branch_id_ledger_id_key" ON "acc_year_close_ledger"("year_close_id", "branch_id", "ledger_id");

-- CreateIndex
CREATE INDEX "acc_year_close_item_branch_id_idx" ON "acc_year_close_item"("branch_id");

-- CreateIndex
CREATE INDEX "acc_year_close_item_party_id_idx" ON "acc_year_close_item"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_year_close_item_year_close_id_kind_source_id_key" ON "acc_year_close_item"("year_close_id", "kind", "source_id");

-- CreateIndex
CREATE INDEX "sto_year_close_line_year_close_id_branch_id_item_id_idx" ON "sto_year_close_line"("year_close_id", "branch_id", "item_id");

-- CreateIndex
CREATE INDEX "sto_year_close_line_branch_id_idx" ON "sto_year_close_line"("branch_id");

-- CreateIndex
CREATE INDEX "sto_year_close_line_item_id_idx" ON "sto_year_close_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_year_close_line_godown_id_idx" ON "sto_year_close_line"("godown_id");

-- CreateIndex
CREATE INDEX "sto_year_close_line_location_id_idx" ON "sto_year_close_line"("location_id");

-- CreateIndex
CREATE INDEX "sto_year_close_layer_branch_id_idx" ON "sto_year_close_layer"("branch_id");

-- CreateIndex
CREATE INDEX "sto_year_close_layer_item_id_idx" ON "sto_year_close_layer"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_year_close_layer_year_close_id_branch_id_item_id_seq_key" ON "sto_year_close_layer"("year_close_id", "branch_id", "item_id", "seq");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_reserves_ledger_id_idx" ON "acc_ledger_mapping"("reserves_ledger_id");

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_reserves_ledger_id_fkey" FOREIGN KEY ("reserves_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_branch" ADD CONSTRAINT "acc_year_close_branch_year_close_id_fkey" FOREIGN KEY ("year_close_id") REFERENCES "acc_year_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_branch" ADD CONSTRAINT "acc_year_close_branch_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_ledger" ADD CONSTRAINT "acc_year_close_ledger_year_close_id_fkey" FOREIGN KEY ("year_close_id") REFERENCES "acc_year_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_ledger" ADD CONSTRAINT "acc_year_close_ledger_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_ledger" ADD CONSTRAINT "acc_year_close_ledger_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_item" ADD CONSTRAINT "acc_year_close_item_year_close_id_fkey" FOREIGN KEY ("year_close_id") REFERENCES "acc_year_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_item" ADD CONSTRAINT "acc_year_close_item_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_year_close_item" ADD CONSTRAINT "acc_year_close_item_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_line" ADD CONSTRAINT "sto_year_close_line_year_close_id_fkey" FOREIGN KEY ("year_close_id") REFERENCES "acc_year_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_line" ADD CONSTRAINT "sto_year_close_line_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_line" ADD CONSTRAINT "sto_year_close_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_line" ADD CONSTRAINT "sto_year_close_line_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_line" ADD CONSTRAINT "sto_year_close_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_layer" ADD CONSTRAINT "sto_year_close_layer_year_close_id_fkey" FOREIGN KEY ("year_close_id") REFERENCES "acc_year_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_layer" ADD CONSTRAINT "sto_year_close_layer_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_year_close_layer" ADD CONSTRAINT "sto_year_close_layer_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- checks
ALTER TABLE "sys_fy" ADD CONSTRAINT "sys_fy_close_state_check" CHECK ("close_state" IN ('OPEN', 'SOFT', 'HARD') AND ("close_state" <> 'HARD' OR NOT "is_open"));
ALTER TABLE "acc_year_close" ADD CONSTRAINT "acc_year_close_status_check" CHECK ("status" IN ('SOFT', 'HARD', 'REJECTED', 'REOPENED'));
ALTER TABLE "acc_year_close" ADD CONSTRAINT "acc_year_close_maker_checker" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "acc_year_close" ADD CONSTRAINT "acc_year_close_reason" CHECK (("status" <> 'HARD' OR "reason" IS NOT NULL) AND ("status" NOT IN ('REJECTED', 'REOPENED') OR "reopen_reason" IS NOT NULL));
-- One live close per company and year.
CREATE UNIQUE INDEX "acc_year_close_live" ON "acc_year_close" ("tenant_id", "fy_code") WHERE "status" IN ('SOFT', 'HARD');
ALTER TABLE "acc_year_close_item" ADD CONSTRAINT "acc_year_close_item_kind_check" CHECK ("kind" IN ('RECEIVABLE', 'PAYABLE', 'RECEIPT', 'PAYMENT', 'DEBIT_NOTE', 'CREDIT_NOTE'));
ALTER TABLE "sto_year_close_line" ADD CONSTRAINT "sto_year_close_line_type_check" CHECK ("stock_type" IN ('FRESH', 'QC_HOLD', 'REJECTED'));

-- ---------------------------------------------------------------- the year lock
-- No ledger or stock row goes into a closed year, whoever writes it: the year is found by the row's year code and by its
-- date. A hard-closed year takes nothing; a soft-closed one only adjustments (ADJUSTMENT_DOC_TYPES in packages/shared
-- year-end.ts). FOR SHARE makes the close wait for postings in flight, and postings wait for the close.
CREATE FUNCTION "year_lock_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE y RECORD;
BEGIN
  FOR y IN SELECT "code", "close_state" FROM "sys_fy"
    WHERE "tenant_id" = NEW."tenant_id" AND ("code" = NEW."fy_code" OR NEW."txn_date" BETWEEN "start_date" AND "end_date") ORDER BY "code" FOR SHARE
  LOOP
    IF y."close_state" = 'HARD' THEN
      RAISE EXCEPTION 'YEAR_HARD_CLOSED: Financial year % is closed and locked, nothing is posted into it', y."code" USING ERRCODE = 'P0001';
    ELSIF y."close_state" = 'SOFT' AND NEW."doc_type" NOT IN ('acc.journal', 'sto.stock_journal', 'acc.year_close') THEN
      RAISE EXCEPTION 'YEAR_SOFT_CLOSED: Financial year % is soft closed, it takes only adjustment journals and stock journals', y."code" USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER "acc_ledger_entry_year_lock" BEFORE INSERT ON "acc_ledger_entry" FOR EACH ROW EXECUTE FUNCTION "year_lock_guard"();
CREATE TRIGGER "sto_stock_ledger_year_lock" BEFORE INSERT ON "sto_stock_ledger" FOR EACH ROW EXECUTE FUNCTION "year_lock_guard"();

-- ---------------------------------------------------------------- standard data for every company
-- The ledger the year's profit or loss moves to (STANDARD_LEDGERS; new companies get it from provisionStandardData).
INSERT INTO "mst_ledger" ("id", "tenant_id", "code", "name", "group", "approval_status")
SELECT gen_random_uuid(), t."id", 'RESERVES', 'Profit and loss account (reserves)', 'LIABILITY', 'APPROVED' FROM "sys_tenant" t
ON CONFLICT ("tenant_id", "code") DO NOTHING;
UPDATE "acc_ledger_mapping" m SET "reserves_ledger_id" = (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'RESERVES' AND "group" = 'LIABILITY') WHERE m."reserves_ledger_id" IS NULL;

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key).
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.year_close.view'), ('acc.year_close.create'), ('acc.year_close.approve'), ('acc.year_close.cancel'),
  ('acc.year_close.export'), ('acc.year_close.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions). Only roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('owner', 'acc.year_close.view'), ('accounts', 'acc.year_close.view'), ('accounts', 'acc.year_close.create'), ('accounts', 'acc.year_close.export'),
  ('accounts', 'acc.year_close.print')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
