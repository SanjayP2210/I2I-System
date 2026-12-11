-- Phase 4a (accounts): voucher engine, append-only ledger postings, ledger mapping, open items, receipts and
-- allocations, party ledgers, Invoice Clearance from receipts. Rules in packages/shared accounts.ts.

-- AlterTable
ALTER TABLE "mst_ledger" ADD COLUMN     "party_id" UUID;

-- AlterTable
ALTER TABLE "ord_order" ADD COLUMN     "receipts_covered" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "receipts_covered_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ord_invoice_clearance" ADD COLUMN     "payment_basis" TEXT;

-- CreateTable
CREATE TABLE "acc_ledger_mapping" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sales_ledger_id" UUID,
    "cgst_ledger_id" UUID,
    "sgst_ledger_id" UUID,
    "igst_ledger_id" UUID,
    "round_off_ledger_id" UUID,
    "receivable_ledger_id" UUID,
    "bank_ledger_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "cash_ledger_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "locked_until" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_ledger_mapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_voucher" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "source_type" TEXT,
    "source_id" UUID,
    "party_id" UUID,
    "ref_no" TEXT,
    "narration" TEXT,
    "adjust_reason" TEXT,
    "total_debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_voucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_voucher_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "ledger_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_voucher_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_ledger_entry" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "txn_date" DATE NOT NULL,
    "voucher_id" UUID NOT NULL,
    "voucher_line_id" UUID,
    "voucher_type_id" UUID NOT NULL,
    "doc_type" TEXT NOT NULL,
    "doc_id" UUID NOT NULL,
    "doc_no" TEXT,
    "ledger_id" UUID NOT NULL,
    "party_id" UUID,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "narration" TEXT,
    "reverses_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_open_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "party_id" UUID NOT NULL,
    "ledger_id" UUID NOT NULL,
    "doc_type" TEXT NOT NULL,
    "doc_id" UUID NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "order_id" UUID,
    "voucher_id" UUID,
    "amount" DECIMAL(18,2) NOT NULL,
    "settled_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_open_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_receipt" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "ledger_id" UUID NOT NULL,
    "order_id" UUID,
    "amount" DECIMAL(18,2) NOT NULL,
    "allocated_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "mode" TEXT NOT NULL DEFAULT 'NEFT',
    "instrument_no" TEXT,
    "instrument_date" DATE,
    "bank_name" TEXT,
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "voucher_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_allocation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "open_item_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "allocated_at" TIMESTAMP(3),
    "allocated_by" UUID,
    "released_at" TIMESTAMP(3),
    "released_by" UUID,
    "release_reason" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "acc_ledger_mapping_tenant_id_key" ON "acc_ledger_mapping"("tenant_id");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_sales_ledger_id_idx" ON "acc_ledger_mapping"("sales_ledger_id");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_cgst_ledger_id_idx" ON "acc_ledger_mapping"("cgst_ledger_id");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_sgst_ledger_id_idx" ON "acc_ledger_mapping"("sgst_ledger_id");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_igst_ledger_id_idx" ON "acc_ledger_mapping"("igst_ledger_id");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_round_off_ledger_id_idx" ON "acc_ledger_mapping"("round_off_ledger_id");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_receivable_ledger_id_idx" ON "acc_ledger_mapping"("receivable_ledger_id");

-- CreateIndex
CREATE INDEX "acc_voucher_tenant_id_branch_id_fy_code_status_idx" ON "acc_voucher"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_voucher_branch_id_idx" ON "acc_voucher"("branch_id");

-- CreateIndex
CREATE INDEX "acc_voucher_voucher_type_id_idx" ON "acc_voucher"("voucher_type_id");

-- CreateIndex
CREATE INDEX "acc_voucher_party_id_idx" ON "acc_voucher"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_voucher_tenant_id_branch_id_voucher_type_id_fy_code_doc_key" ON "acc_voucher"("tenant_id", "branch_id", "voucher_type_id", "fy_code", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "acc_voucher_tenant_id_source_type_source_id_key" ON "acc_voucher"("tenant_id", "source_type", "source_id");

-- CreateIndex
CREATE INDEX "acc_voucher_line_ledger_id_idx" ON "acc_voucher_line"("ledger_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_voucher_line_voucher_id_seq_key" ON "acc_voucher_line"("voucher_id", "seq");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_tenant_id_ledger_id_txn_date_idx" ON "acc_ledger_entry"("tenant_id", "ledger_id", "txn_date");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_tenant_id_doc_type_doc_id_idx" ON "acc_ledger_entry"("tenant_id", "doc_type", "doc_id");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_branch_id_idx" ON "acc_ledger_entry"("branch_id");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_voucher_id_idx" ON "acc_ledger_entry"("voucher_id");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_voucher_line_id_idx" ON "acc_ledger_entry"("voucher_line_id");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_voucher_type_id_idx" ON "acc_ledger_entry"("voucher_type_id");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_ledger_id_idx" ON "acc_ledger_entry"("ledger_id");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_party_id_idx" ON "acc_ledger_entry"("party_id");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_reverses_id_idx" ON "acc_ledger_entry"("reverses_id");

-- CreateIndex
CREATE INDEX "acc_open_item_tenant_id_branch_id_party_id_status_idx" ON "acc_open_item"("tenant_id", "branch_id", "party_id", "status");

-- CreateIndex
CREATE INDEX "acc_open_item_branch_id_idx" ON "acc_open_item"("branch_id");

-- CreateIndex
CREATE INDEX "acc_open_item_party_id_idx" ON "acc_open_item"("party_id");

-- CreateIndex
CREATE INDEX "acc_open_item_ledger_id_idx" ON "acc_open_item"("ledger_id");

-- CreateIndex
CREATE INDEX "acc_open_item_order_id_idx" ON "acc_open_item"("order_id");

-- CreateIndex
CREATE INDEX "acc_open_item_voucher_id_idx" ON "acc_open_item"("voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_open_item_tenant_id_doc_type_doc_id_key" ON "acc_open_item"("tenant_id", "doc_type", "doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_receipt_voucher_id_key" ON "acc_receipt"("voucher_id");

-- CreateIndex
CREATE INDEX "acc_receipt_tenant_id_branch_id_fy_code_status_idx" ON "acc_receipt"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_receipt_branch_id_idx" ON "acc_receipt"("branch_id");

-- CreateIndex
CREATE INDEX "acc_receipt_voucher_type_id_idx" ON "acc_receipt"("voucher_type_id");

-- CreateIndex
CREATE INDEX "acc_receipt_party_id_idx" ON "acc_receipt"("party_id");

-- CreateIndex
CREATE INDEX "acc_receipt_ledger_id_idx" ON "acc_receipt"("ledger_id");

-- CreateIndex
CREATE INDEX "acc_receipt_order_id_idx" ON "acc_receipt"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_receipt_tenant_id_branch_id_doc_no_key" ON "acc_receipt"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "acc_allocation_receipt_id_idx" ON "acc_allocation"("receipt_id");

-- CreateIndex
CREATE INDEX "acc_allocation_open_item_id_idx" ON "acc_allocation"("open_item_id");

-- CreateIndex
CREATE INDEX "acc_allocation_tenant_id_status_idx" ON "acc_allocation"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "mst_ledger_party_id_key" ON "mst_ledger"("party_id");

-- AddForeignKey
ALTER TABLE "mst_ledger" ADD CONSTRAINT "mst_ledger_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_sales_ledger_id_fkey" FOREIGN KEY ("sales_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_cgst_ledger_id_fkey" FOREIGN KEY ("cgst_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_sgst_ledger_id_fkey" FOREIGN KEY ("sgst_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_igst_ledger_id_fkey" FOREIGN KEY ("igst_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_round_off_ledger_id_fkey" FOREIGN KEY ("round_off_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_receivable_ledger_id_fkey" FOREIGN KEY ("receivable_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_voucher_line" ADD CONSTRAINT "acc_voucher_line_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_voucher_line" ADD CONSTRAINT "acc_voucher_line_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_voucher_line_id_fkey" FOREIGN KEY ("voucher_line_id") REFERENCES "acc_voucher_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "acc_ledger_entry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_allocation" ADD CONSTRAINT "acc_allocation_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "acc_receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_allocation" ADD CONSTRAINT "acc_allocation_open_item_id_fkey" FOREIGN KEY ("open_item_id") REFERENCES "acc_open_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- checks (values in packages/shared accounts.ts)
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
-- Double entry: a voucher's debits equal its credits, always (a draft is checked when saved).
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_balanced_check" CHECK ("total_debit" = "total_credit" AND "total_debit" >= 0);
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_posted_check" CHECK ("status" NOT IN ('AU') OR "doc_no" IS NOT NULL);
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "acc_voucher_line" ADD CONSTRAINT "acc_voucher_line_amount_check" CHECK ("debit" >= 0 AND "credit" >= 0 AND (("debit" > 0) <> ("credit" > 0)));
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_amount_check" CHECK ("debit" >= 0 AND "credit" >= 0 AND (("debit" > 0) <> ("credit" > 0)));
ALTER TABLE "acc_ledger_entry" ADD CONSTRAINT "acc_ledger_entry_reverses_check" CHECK ("reverses_id" IS NULL OR "reverses_id" <> "id");
-- A posted row is reversed at most once.
CREATE UNIQUE INDEX "acc_ledger_entry_reverses_once_key" ON "acc_ledger_entry"("reverses_id") WHERE "reverses_id" IS NOT NULL;
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_amount_check" CHECK ("amount" > 0 AND "settled_amount" >= 0 AND "settled_amount" <= "amount");
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_status_check" CHECK ("status" IN ('OPEN', 'SETTLED', 'CANCELLED'));
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_amount_check" CHECK ("amount" > 0 AND "allocated_amount" >= 0 AND "allocated_amount" <= "amount");
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_mode_check" CHECK ("mode" IN ('CASH', 'CHEQUE', 'NEFT', 'RTGS', 'UPI', 'CARD', 'OTHER'));
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_posted_check" CHECK ("status" NOT IN ('AU') OR "doc_no" IS NOT NULL);
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "acc_allocation" ADD CONSTRAINT "acc_allocation_amount_check" CHECK ("amount" > 0);
ALTER TABLE "acc_allocation" ADD CONSTRAINT "acc_allocation_status_check" CHECK ("status" IN ('PLANNED', 'ACTIVE', 'RELEASED'));
ALTER TABLE "ord_invoice_clearance" ADD CONSTRAINT "ord_invoice_clearance_payment_basis_check" CHECK ("payment_basis" IS NULL OR "payment_basis" IN ('RECEIPTS', 'MANUAL_MARKER', 'CREDIT_TERMS', 'NO_PAYMENT_STEP'));

-- ---------------------------------------------------------------- ledger postings: append-only and balanced
CREATE FUNCTION "acc_ledger_entry_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'acc_ledger_entry is append-only: post a reversing row instead' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER "acc_ledger_entry_no_update" BEFORE UPDATE OR DELETE ON "acc_ledger_entry" FOR EACH ROW EXECUTE FUNCTION "acc_ledger_entry_append_only"();
CREATE TRIGGER "acc_ledger_entry_no_truncate" BEFORE TRUNCATE ON "acc_ledger_entry" FOR EACH STATEMENT EXECUTE FUNCTION "acc_ledger_entry_append_only"();

-- At commit, every voucher that received postings must balance (its debits equal its credits).
CREATE FUNCTION "acc_ledger_entry_balanced"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE diff NUMERIC;
BEGIN
  SELECT COALESCE(SUM("debit"), 0) - COALESCE(SUM("credit"), 0) INTO diff FROM "acc_ledger_entry" WHERE "voucher_id" = NEW."voucher_id";
  IF diff <> 0 THEN
    RAISE EXCEPTION 'Voucher % does not balance: debits and credits differ by %', NEW."voucher_id", diff USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "acc_ledger_entry_balance" AFTER INSERT ON "acc_ledger_entry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "acc_ledger_entry_balanced"();

-- ---------------------------------------------------------------- standard data for every company
-- Accounting voucher types (STANDARD_VOUCHER_TYPES in stock.ts; new companies get them from provisionStandardData).
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", v."code", v."name", v."series_code", v."doc_type", '0', true
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('SV', 'Sales voucher', NULL, 'dis.invoice'),
  ('RCT', 'Receipt', 'RCT', 'acc.receipt'),
  ('JV', 'Journal', 'JV', 'acc.journal')
) AS v("code", "name", "series_code", "doc_type")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- Standard posting ledgers (STANDARD_LEDGERS in accounts.ts); a company's own ledger with the same code is kept.
INSERT INTO "mst_ledger" ("id", "tenant_id", "code", "name", "group", "approval_status")
SELECT gen_random_uuid(), t."id", l."code", l."name", l."group", 'APPROVED'
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('SALES', 'Sales', 'INCOME'),
  ('CGST-OUT', 'CGST output', 'LIABILITY'),
  ('SGST-OUT', 'SGST output', 'LIABILITY'),
  ('IGST-OUT', 'IGST output', 'LIABILITY'),
  ('ROUND-OFF', 'Round off', 'EXPENSE'),
  ('DEBTORS', 'Sundry debtors (control)', 'ASSET'),
  ('CASH', 'Cash in hand', 'ASSET'),
  ('BANK', 'Bank account', 'ASSET')
) AS l("code", "name", "group")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- The ledger mapping of every company, pointing at those ledgers (changed on the Ledger Mapping page).
INSERT INTO "acc_ledger_mapping" ("id", "tenant_id", "sales_ledger_id", "cgst_ledger_id", "sgst_ledger_id", "igst_ledger_id", "round_off_ledger_id", "receivable_ledger_id", "bank_ledger_ids", "cash_ledger_ids")
SELECT gen_random_uuid(), t."id",
  (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'SALES'),
  (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'CGST-OUT'),
  (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'SGST-OUT'),
  (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'IGST-OUT'),
  (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'ROUND-OFF'),
  (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'DEBTORS'),
  ARRAY(SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'BANK'),
  ARRAY(SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = t."id" AND "code" = 'CASH')
FROM "sys_tenant" t
ON CONFLICT ("tenant_id") DO NOTHING;

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key).
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.open_item.view'), ('acc.open_item.export'), ('acc.open_item.print'),
  ('acc.ledger_entry.view'), ('acc.ledger_entry.export'), ('acc.ledger_entry.print'),
  ('acc.ledger_mapping.view'), ('acc.ledger_mapping.edit')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Accounts role starts as a new company's does (defaultRolePermissions): the receivables and ledger
-- reports and the ledger mapping. Approve and cancel on receipts and journals stay control actions an admin grants in
-- Role Master with limits. Only seeded roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.open_item.view'), ('acc.open_item.export'), ('acc.open_item.print'),
  ('acc.ledger_entry.view'), ('acc.ledger_entry.export'), ('acc.ledger_entry.print'),
  ('acc.ledger_mapping.view'), ('acc.ledger_mapping.edit')
) AS k("permission")
WHERE r."key" = 'accounts' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
