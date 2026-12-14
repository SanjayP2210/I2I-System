-- Phase 4b (accounts): opening balances, vendor bills with three-way match, vendor payments, debit and credit notes,
-- TDS sections, payables, credit-client clearance. Rules in packages/shared payables.ts.

-- AlterTable
ALTER TABLE "acc_allocation" ADD COLUMN     "note_id" UUID,
ADD COLUMN     "payment_id" UUID,
ALTER COLUMN "receipt_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "acc_ledger_mapping" ADD COLUMN     "cgst_in_ledger_id" UUID,
ADD COLUMN     "igst_in_ledger_id" UUID,
ADD COLUMN     "opening_suspense_ledger_id" UUID,
ADD COLUMN     "payable_ledger_id" UUID,
ADD COLUMN     "purchase_ledger_id" UUID,
ADD COLUMN     "sgst_in_ledger_id" UUID,
ADD COLUMN     "tds_payable_ledger_id" UUID;

-- AlterTable
ALTER TABLE "acc_open_item" ADD COLUMN     "side" TEXT NOT NULL DEFAULT 'R';

-- AlterTable
ALTER TABLE "mst_party" ADD COLUMN     "credit_limit" DECIMAL(18,2),
ADD COLUMN     "tds_section_id" UUID;

-- CreateTable
CREATE TABLE "acc_tds_section" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rate_pct" DECIMAL(5,2) NOT NULL,
    "on_basic" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "approval_status" TEXT NOT NULL DEFAULT 'DRAFT',
    "entered_by" UUID,
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_tds_section_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_vendor_bill" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "vendor_id" UUID NOT NULL,
    "po_id" UUID,
    "grn_id" UUID,
    "bill_no" TEXT NOT NULL,
    "bill_no_key" TEXT NOT NULL,
    "bill_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "intra_state" BOOLEAN NOT NULL DEFAULT true,
    "basic" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "non_taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "bill_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tds_section_id" UUID,
    "tds_rate_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tds_on_basic" BOOLEAN NOT NULL DEFAULT true,
    "tds_base" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tds_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "match_status" TEXT NOT NULL DEFAULT 'MATCHED',
    "override_reason" TEXT,
    "override_by" UUID,
    "override_at" TIMESTAMP(3),
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "voucher_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_vendor_bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_vendor_bill_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "grn_line_id" UUID NOT NULL,
    "po_line_id" UUID,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "hsn_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "disc_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "net_rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE',
    "gst_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "cgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "accepted_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "billed_elsewhere" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "po_rate" DECIMAL(18,4),
    "match_status" TEXT NOT NULL DEFAULT 'OK',
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_vendor_bill_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_payment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "ledger_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "tds_section_id" UUID,
    "tds_rate_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tds_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "allocated_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "mode" TEXT NOT NULL DEFAULT 'NEFT',
    "instrument_no" TEXT,
    "instrument_date" DATE,
    "bank_name" TEXT,
    "print_name" TEXT,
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

    CONSTRAINT "acc_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_note" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "source_no" TEXT,
    "note_reason" TEXT NOT NULL DEFAULT 'OTHER',
    "intra_state" BOOLEAN NOT NULL DEFAULT true,
    "basic" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "adjusted_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ref_no" TEXT,
    "ref_date" DATE,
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

    CONSTRAINT "acc_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_note_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "note_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "source_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "hsn_id" UUID,
    "rejection_memo_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE',
    "gst_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "cgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_note_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_opening_balance" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "total_debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "suspense" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "acc_opening_balance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acc_opening_balance_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "opening_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "ledger_id" UUID NOT NULL,
    "party_id" UUID,
    "ref_no" TEXT,
    "ref_date" DATE,
    "due_date" DATE,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_opening_balance_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "acc_tds_section_tenant_id_approval_status_idx" ON "acc_tds_section"("tenant_id", "approval_status");

-- CreateIndex
CREATE UNIQUE INDEX "acc_tds_section_tenant_id_code_effective_from_key" ON "acc_tds_section"("tenant_id", "code", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "acc_vendor_bill_voucher_id_key" ON "acc_vendor_bill"("voucher_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_tenant_id_branch_id_fy_code_status_idx" ON "acc_vendor_bill"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_tenant_id_vendor_id_fy_code_bill_no_key_idx" ON "acc_vendor_bill"("tenant_id", "vendor_id", "fy_code", "bill_no_key");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_branch_id_idx" ON "acc_vendor_bill"("branch_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_voucher_type_id_idx" ON "acc_vendor_bill"("voucher_type_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_vendor_id_idx" ON "acc_vendor_bill"("vendor_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_po_id_idx" ON "acc_vendor_bill"("po_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_grn_id_idx" ON "acc_vendor_bill"("grn_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_tds_section_id_idx" ON "acc_vendor_bill"("tds_section_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_vendor_bill_tenant_id_branch_id_doc_no_key" ON "acc_vendor_bill"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_line_grn_line_id_idx" ON "acc_vendor_bill_line"("grn_line_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_line_po_line_id_idx" ON "acc_vendor_bill_line"("po_line_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_line_item_id_idx" ON "acc_vendor_bill_line"("item_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_line_uom_id_idx" ON "acc_vendor_bill_line"("uom_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_line_hsn_id_idx" ON "acc_vendor_bill_line"("hsn_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_vendor_bill_line_bill_id_seq_key" ON "acc_vendor_bill_line"("bill_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "acc_payment_voucher_id_key" ON "acc_payment"("voucher_id");

-- CreateIndex
CREATE INDEX "acc_payment_tenant_id_branch_id_fy_code_status_idx" ON "acc_payment"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_payment_branch_id_idx" ON "acc_payment"("branch_id");

-- CreateIndex
CREATE INDEX "acc_payment_voucher_type_id_idx" ON "acc_payment"("voucher_type_id");

-- CreateIndex
CREATE INDEX "acc_payment_party_id_idx" ON "acc_payment"("party_id");

-- CreateIndex
CREATE INDEX "acc_payment_ledger_id_idx" ON "acc_payment"("ledger_id");

-- CreateIndex
CREATE INDEX "acc_payment_tds_section_id_idx" ON "acc_payment"("tds_section_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_payment_tenant_id_branch_id_doc_no_key" ON "acc_payment"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "acc_note_voucher_id_key" ON "acc_note"("voucher_id");

-- CreateIndex
CREATE INDEX "acc_note_tenant_id_branch_id_fy_code_status_idx" ON "acc_note"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_note_tenant_id_source_type_source_id_idx" ON "acc_note"("tenant_id", "source_type", "source_id");

-- CreateIndex
CREATE INDEX "acc_note_branch_id_idx" ON "acc_note"("branch_id");

-- CreateIndex
CREATE INDEX "acc_note_voucher_type_id_idx" ON "acc_note"("voucher_type_id");

-- CreateIndex
CREATE INDEX "acc_note_party_id_idx" ON "acc_note"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_note_tenant_id_branch_id_voucher_type_id_doc_no_key" ON "acc_note"("tenant_id", "branch_id", "voucher_type_id", "doc_no");

-- CreateIndex
CREATE INDEX "acc_note_line_source_line_id_idx" ON "acc_note_line"("source_line_id");

-- CreateIndex
CREATE INDEX "acc_note_line_item_id_idx" ON "acc_note_line"("item_id");

-- CreateIndex
CREATE INDEX "acc_note_line_uom_id_idx" ON "acc_note_line"("uom_id");

-- CreateIndex
CREATE INDEX "acc_note_line_hsn_id_idx" ON "acc_note_line"("hsn_id");

-- CreateIndex
CREATE INDEX "acc_note_line_rejection_memo_id_idx" ON "acc_note_line"("rejection_memo_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_note_line_note_id_seq_key" ON "acc_note_line"("note_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "acc_opening_balance_voucher_id_key" ON "acc_opening_balance"("voucher_id");

-- CreateIndex
CREATE INDEX "acc_opening_balance_tenant_id_branch_id_fy_code_status_idx" ON "acc_opening_balance"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_opening_balance_branch_id_idx" ON "acc_opening_balance"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_opening_balance_tenant_id_branch_id_doc_no_key" ON "acc_opening_balance"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "acc_opening_balance_line_ledger_id_idx" ON "acc_opening_balance_line"("ledger_id");

-- CreateIndex
CREATE INDEX "acc_opening_balance_line_party_id_idx" ON "acc_opening_balance_line"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_opening_balance_line_opening_id_seq_key" ON "acc_opening_balance_line"("opening_id", "seq");

-- CreateIndex
CREATE INDEX "acc_allocation_payment_id_idx" ON "acc_allocation"("payment_id");

-- CreateIndex
CREATE INDEX "acc_allocation_note_id_idx" ON "acc_allocation"("note_id");

-- AddForeignKey
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_tds_section_id_fkey" FOREIGN KEY ("tds_section_id") REFERENCES "acc_tds_section"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_debit_note_id_fkey" FOREIGN KEY ("debit_note_id") REFERENCES "acc_note"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_purchase_ledger_id_fkey" FOREIGN KEY ("purchase_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_cgst_in_ledger_id_fkey" FOREIGN KEY ("cgst_in_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_sgst_in_ledger_id_fkey" FOREIGN KEY ("sgst_in_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_igst_in_ledger_id_fkey" FOREIGN KEY ("igst_in_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_payable_ledger_id_fkey" FOREIGN KEY ("payable_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_tds_payable_ledger_id_fkey" FOREIGN KEY ("tds_payable_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_opening_suspense_ledger_id_fkey" FOREIGN KEY ("opening_suspense_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_allocation" ADD CONSTRAINT "acc_allocation_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "acc_payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_allocation" ADD CONSTRAINT "acc_allocation_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "acc_note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "pur_po"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_grn_id_fkey" FOREIGN KEY ("grn_id") REFERENCES "sto_grn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_tds_section_id_fkey" FOREIGN KEY ("tds_section_id") REFERENCES "acc_tds_section"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "acc_vendor_bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_grn_line_id_fkey" FOREIGN KEY ("grn_line_id") REFERENCES "sto_grn_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "pur_po_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_tds_section_id_fkey" FOREIGN KEY ("tds_section_id") REFERENCES "acc_tds_section"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note_line" ADD CONSTRAINT "acc_note_line_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "acc_note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note_line" ADD CONSTRAINT "acc_note_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note_line" ADD CONSTRAINT "acc_note_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note_line" ADD CONSTRAINT "acc_note_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_note_line" ADD CONSTRAINT "acc_note_line_rejection_memo_id_fkey" FOREIGN KEY ("rejection_memo_id") REFERENCES "qc_rejection_memo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_opening_balance" ADD CONSTRAINT "acc_opening_balance_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_opening_balance" ADD CONSTRAINT "acc_opening_balance_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_opening_balance_line" ADD CONSTRAINT "acc_opening_balance_line_opening_id_fkey" FOREIGN KEY ("opening_id") REFERENCES "acc_opening_balance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_opening_balance_line" ADD CONSTRAINT "acc_opening_balance_line_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_opening_balance_line" ADD CONSTRAINT "acc_opening_balance_line_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------- checks (values in packages/shared payables.ts)
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_credit_limit_check" CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);
ALTER TABLE "acc_open_item" ADD CONSTRAINT "acc_open_item_side_check" CHECK ("side" IN ('R', 'P'));
-- An allocation belongs to exactly one receipt, payment or note.
ALTER TABLE "acc_allocation" ADD CONSTRAINT "acc_allocation_source_check" CHECK (num_nonnulls("receipt_id", "payment_id", "note_id") = 1);
ALTER TABLE "acc_tds_section" ADD CONSTRAINT "acc_tds_section_rate_check" CHECK ("rate_pct" >= 0 AND "rate_pct" <= 100);
ALTER TABLE "acc_tds_section" ADD CONSTRAINT "acc_tds_section_dates_check" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");
ALTER TABLE "acc_tds_section" ADD CONSTRAINT "acc_tds_section_approval_status_check" CHECK ("approval_status" IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'));
ALTER TABLE "acc_tds_section" ADD CONSTRAINT "acc_tds_section_maker_checker_check" CHECK ("approved_by" IS NULL OR "entered_by" IS NULL OR "approved_by" <> "entered_by");

ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_match_status_check" CHECK ("match_status" IN ('MATCHED', 'MISMATCH', 'OVERRIDDEN'));
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_override_check" CHECK ("match_status" <> 'OVERRIDDEN' OR ("override_reason" IS NOT NULL AND "override_by" IS NOT NULL));
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_posted_check" CHECK ("status" <> 'AU' OR ("doc_no" IS NOT NULL AND "match_status" <> 'MISMATCH'));
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_totals_check" CHECK ("bill_total" >= 0 AND "tds_amount" >= 0 AND "tds_amount" <= "bill_total" AND "net_payable" = "bill_total" - "tds_amount" AND "tds_rate_pct" >= 0 AND "tds_rate_pct" <= 100);
-- The vendor's invoice number is entered once per vendor and year (bills not cancelled).
CREATE UNIQUE INDEX "acc_vendor_bill_vendor_bill_no_key" ON "acc_vendor_bill"("tenant_id", "vendor_id", "fy_code", "bill_no_key") WHERE "status" <> 'CN';
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0 AND "accepted_qty" >= 0 AND "billed_elsewhere" >= 0);
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_match_status_check" CHECK ("match_status" IN ('OK', 'QTY', 'RATE', 'QTY_RATE'));
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_billed_qty_check" CHECK ("billed_qty" >= 0);

ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_amount_check" CHECK ("amount" > 0 AND "tds_amount" >= 0 AND "tds_amount" < "amount" AND "net_amount" = "amount" - "tds_amount" AND "allocated_amount" >= 0 AND "allocated_amount" <= "amount");
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_mode_check" CHECK ("mode" IN ('CASH', 'CHEQUE', 'NEFT', 'RTGS', 'UPI', 'CARD', 'OTHER'));
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_posted_check" CHECK ("status" <> 'AU' OR "doc_no" IS NOT NULL);
ALTER TABLE "acc_payment" ADD CONSTRAINT "acc_payment_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");

ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_kind_check" CHECK ("kind" IN ('DEBIT', 'CREDIT'));
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_source_check" CHECK (("kind" = 'DEBIT' AND "source_type" = 'acc.vendor_bill') OR ("kind" = 'CREDIT' AND "source_type" = 'dis.invoice'));
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_reason_check" CHECK ("note_reason" IN ('REJECTION', 'SHORT_SUPPLY', 'RATE_DIFFERENCE', 'SALES_RETURN', 'DISCOUNT', 'OTHER'));
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_posted_check" CHECK ("status" <> 'AU' OR "doc_no" IS NOT NULL);
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_amount_check" CHECK ("total" >= 0 AND "adjusted_amount" >= 0 AND "adjusted_amount" <= "total");
ALTER TABLE "acc_note_line" ADD CONSTRAINT "acc_note_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0);
ALTER TABLE "acc_note_line" ADD CONSTRAINT "acc_note_line_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));

ALTER TABLE "acc_opening_balance" ADD CONSTRAINT "acc_opening_balance_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "acc_opening_balance" ADD CONSTRAINT "acc_opening_balance_posted_check" CHECK ("status" <> 'AU' OR "doc_no" IS NOT NULL);
ALTER TABLE "acc_opening_balance" ADD CONSTRAINT "acc_opening_balance_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "acc_opening_balance" ADD CONSTRAINT "acc_opening_balance_totals_check" CHECK ("total_debit" >= 0 AND "total_credit" >= 0 AND "suspense" = "total_debit" - "total_credit");
-- One live opening entry per branch and year.
CREATE UNIQUE INDEX "acc_opening_balance_branch_year_key" ON "acc_opening_balance"("tenant_id", "branch_id", "fy_code") WHERE "status" <> 'CN';
ALTER TABLE "acc_opening_balance_line" ADD CONSTRAINT "acc_opening_balance_line_amount_check" CHECK ("debit" >= 0 AND "credit" >= 0 AND (("debit" > 0) <> ("credit" > 0)));

-- ---------------------------------------------------------------- approved opening balances are locked
CREATE FUNCTION "acc_opening_balance_locked"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st TEXT;
BEGIN
  IF TG_TABLE_NAME = 'acc_opening_balance' THEN
    IF OLD."status" = 'AU' THEN
      RAISE EXCEPTION 'Opening balance % is approved and locked', OLD."doc_no" USING ERRCODE = 'P0001';
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;
  SELECT "status" INTO st FROM "acc_opening_balance" WHERE "id" = COALESCE(NEW."opening_id", OLD."opening_id");
  IF st = 'AU' THEN
    RAISE EXCEPTION 'Opening balance lines are locked once the entry is approved' USING ERRCODE = 'P0001';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER "acc_opening_balance_lock" BEFORE UPDATE OR DELETE ON "acc_opening_balance" FOR EACH ROW EXECUTE FUNCTION "acc_opening_balance_locked"();
CREATE TRIGGER "acc_opening_balance_line_lock" BEFORE INSERT OR UPDATE OR DELETE ON "acc_opening_balance_line" FOR EACH ROW EXECUTE FUNCTION "acc_opening_balance_locked"();

-- ---------------------------------------------------------------- standard data for every company
-- Voucher types (STANDARD_VOUCHER_TYPES in stock.ts; new companies get them from provisionStandardData).
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", v."code", v."name", v."series_code", v."doc_type", '0', true
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('PB', 'Purchase bill', 'PB', 'acc.vendor_bill'),
  ('PMT', 'Vendor payment', 'PMT', 'acc.payment'),
  ('DN', 'Debit note', 'DN', 'acc.note'),
  ('CRN', 'Credit note', 'CRN', 'acc.note'),
  ('OPB', 'Opening balance', 'OPB', 'acc.opening_balance')
) AS v("code", "name", "series_code", "doc_type")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- Posting ledgers (STANDARD_LEDGERS in accounts.ts); a company's own ledger with the same code is kept.
INSERT INTO "mst_ledger" ("id", "tenant_id", "code", "name", "group", "approval_status")
SELECT gen_random_uuid(), t."id", l."code", l."name", l."group", 'APPROVED'
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('PURCHASE', 'Purchases', 'EXPENSE'),
  ('CGST-IN', 'CGST input', 'ASSET'),
  ('SGST-IN', 'SGST input', 'ASSET'),
  ('IGST-IN', 'IGST input', 'ASSET'),
  ('CREDITORS', 'Sundry creditors (control)', 'LIABILITY'),
  ('TDS-PAYABLE', 'TDS payable', 'LIABILITY'),
  ('OPENING-SUSPENSE', 'Opening balance suspense', 'LIABILITY')
) AS l("code", "name", "group")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- The new mapping entries point at those ledgers (changed on the Ledger Mapping page).
UPDATE "acc_ledger_mapping" m SET
  "purchase_ledger_id" = COALESCE(m."purchase_ledger_id", (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'PURCHASE')),
  "cgst_in_ledger_id" = COALESCE(m."cgst_in_ledger_id", (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'CGST-IN')),
  "sgst_in_ledger_id" = COALESCE(m."sgst_in_ledger_id", (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'SGST-IN')),
  "igst_in_ledger_id" = COALESCE(m."igst_in_ledger_id", (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'IGST-IN')),
  "payable_ledger_id" = COALESCE(m."payable_ledger_id", (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'CREDITORS')),
  "tds_payable_ledger_id" = COALESCE(m."tds_payable_ledger_id", (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'TDS-PAYABLE')),
  "opening_suspense_ledger_id" = COALESCE(m."opening_suspense_ledger_id", (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'OPENING-SUSPENSE'));

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key). The match override stays Admin only.
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.vendor_bill.override'),
  ('acc.opening_balance.view'), ('acc.opening_balance.create'), ('acc.opening_balance.edit'), ('acc.opening_balance.approve'), ('acc.opening_balance.export'), ('acc.opening_balance.print'),
  ('acc.tds_section.view'), ('acc.tds_section.create'), ('acc.tds_section.edit'), ('acc.tds_section.approve'), ('acc.tds_section.export'), ('acc.tds_section.print'),
  ('acc.payable.view'), ('acc.payable.export'), ('acc.payable.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Accounts role starts as a new company's does (defaultRolePermissions): opening balances, TDS sections
-- and the payables reports to work; approvals and the override stay control actions an admin grants with limits.
-- The Owner role reads the payables reports. Only seeded roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.opening_balance.view'), ('acc.opening_balance.create'), ('acc.opening_balance.edit'), ('acc.opening_balance.export'), ('acc.opening_balance.print'),
  ('acc.tds_section.view'), ('acc.tds_section.create'), ('acc.tds_section.edit'), ('acc.tds_section.export'), ('acc.tds_section.print'),
  ('acc.payable.view'), ('acc.payable.export'), ('acc.payable.print')
) AS k("permission")
WHERE r."key" = 'accounts' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;

INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('acc.payable.view'), ('acc.payable.export'), ('acc.payable.print')) AS k("permission")
WHERE r."key" = 'owner' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;

-- ---------------------------------------------------------------- indexes on foreign keys (schema rule: every FK leads an index)
CREATE INDEX "acc_ledger_mapping_purchase_ledger_id_idx" ON "acc_ledger_mapping"("purchase_ledger_id");
CREATE INDEX "acc_ledger_mapping_cgst_in_ledger_id_idx" ON "acc_ledger_mapping"("cgst_in_ledger_id");
CREATE INDEX "acc_ledger_mapping_sgst_in_ledger_id_idx" ON "acc_ledger_mapping"("sgst_in_ledger_id");
CREATE INDEX "acc_ledger_mapping_igst_in_ledger_id_idx" ON "acc_ledger_mapping"("igst_in_ledger_id");
CREATE INDEX "acc_ledger_mapping_payable_ledger_id_idx" ON "acc_ledger_mapping"("payable_ledger_id");
CREATE INDEX "acc_ledger_mapping_tds_payable_ledger_id_idx" ON "acc_ledger_mapping"("tds_payable_ledger_id");
CREATE INDEX "acc_ledger_mapping_opening_suspense_ledger_id_idx" ON "acc_ledger_mapping"("opening_suspense_ledger_id");
CREATE INDEX "mst_party_tds_section_id_idx" ON "mst_party"("tds_section_id");
CREATE INDEX "qc_rejection_memo_debit_note_id_idx" ON "qc_rejection_memo"("debit_note_id");
-- Two 3f-1 foreign keys left without an index.
CREATE INDEX IF NOT EXISTS "sto_issue_line_job_card_line_id_idx" ON "sto_issue_line"("job_card_line_id");
CREATE INDEX IF NOT EXISTS "sto_issue_line_location_id_idx" ON "sto_issue_line"("location_id");
