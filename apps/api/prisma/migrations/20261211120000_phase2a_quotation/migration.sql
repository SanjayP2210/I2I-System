-- AlterTable
ALTER TABLE "mst_party" ADD COLUMN     "marketing_user_id" UUID;

-- AlterTable
ALTER TABLE "sys_role" ADD COLUMN     "own_parties_only" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sys_user" ADD COLUMN     "reports_to_id" UUID;

-- CreateTable
CREATE TABLE "sal_quotation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "contact_name" TEXT,
    "contact_phone" TEXT,
    "contact_email" TEXT,
    "payment_term_id" UUID,
    "delivery_terms" TEXT,
    "terms" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "valid_until" DATE,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "revisions" JSONB NOT NULL DEFAULT '[]',
    "quote_by_id" UUID,
    "accepted_at" TIMESTAMP(3),
    "intra_state" BOOLEAN NOT NULL DEFAULT true,
    "sub_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "sal_quotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sal_quotation_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "description" TEXT,
    "uom_id" UUID NOT NULL,
    "hsn_id" UUID NOT NULL,
    "gst_rate" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "list_rate" DECIMAL(18,4) NOT NULL,
    "disc_pct" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "cgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cost_price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "delivery_days" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sal_quotation_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sal_proforma" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "contact_name" TEXT,
    "contact_phone" TEXT,
    "contact_email" TEXT,
    "payment_term_id" UUID,
    "delivery_terms" TEXT,
    "terms" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "quotation_id" UUID NOT NULL,
    "po_no" TEXT,
    "po_date" DATE,
    "intra_state" BOOLEAN NOT NULL DEFAULT true,
    "sub_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "sal_proforma_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sal_proforma_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "description" TEXT,
    "uom_id" UUID NOT NULL,
    "hsn_id" UUID NOT NULL,
    "gst_rate" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "list_rate" DECIMAL(18,4) NOT NULL,
    "disc_pct" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "cgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cost_price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "delivery_days" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sal_proforma_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sal_quotation_tenant_id_branch_id_fy_code_status_idx" ON "sal_quotation"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sal_quotation_branch_id_idx" ON "sal_quotation"("branch_id");

-- CreateIndex
CREATE INDEX "sal_quotation_party_id_idx" ON "sal_quotation"("party_id");

-- CreateIndex
CREATE INDEX "sal_quotation_payment_term_id_idx" ON "sal_quotation"("payment_term_id");

-- CreateIndex
CREATE INDEX "sal_quotation_quote_by_id_idx" ON "sal_quotation"("quote_by_id");

-- CreateIndex
-- Series run per branch (01_DECISIONS #36), so a number is unique within its branch.
CREATE UNIQUE INDEX "sal_quotation_tenant_id_branch_id_doc_no_key" ON "sal_quotation"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sal_quotation_line_item_id_idx" ON "sal_quotation_line"("item_id");

-- CreateIndex
CREATE INDEX "sal_quotation_line_uom_id_idx" ON "sal_quotation_line"("uom_id");

-- CreateIndex
CREATE INDEX "sal_quotation_line_hsn_id_idx" ON "sal_quotation_line"("hsn_id");

-- CreateIndex
CREATE UNIQUE INDEX "sal_quotation_line_doc_id_seq_key" ON "sal_quotation_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sal_proforma_tenant_id_branch_id_fy_code_status_idx" ON "sal_proforma"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sal_proforma_branch_id_idx" ON "sal_proforma"("branch_id");

-- CreateIndex
CREATE INDEX "sal_proforma_party_id_idx" ON "sal_proforma"("party_id");

-- CreateIndex
CREATE INDEX "sal_proforma_payment_term_id_idx" ON "sal_proforma"("payment_term_id");

-- CreateIndex
CREATE INDEX "sal_proforma_quotation_id_idx" ON "sal_proforma"("quotation_id");

-- CreateIndex
CREATE UNIQUE INDEX "sal_proforma_tenant_id_branch_id_doc_no_key" ON "sal_proforma"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sal_proforma_line_item_id_idx" ON "sal_proforma_line"("item_id");

-- CreateIndex
CREATE INDEX "sal_proforma_line_uom_id_idx" ON "sal_proforma_line"("uom_id");

-- CreateIndex
CREATE INDEX "sal_proforma_line_hsn_id_idx" ON "sal_proforma_line"("hsn_id");

-- CreateIndex
CREATE UNIQUE INDEX "sal_proforma_line_doc_id_seq_key" ON "sal_proforma_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "mst_party_marketing_user_id_idx" ON "mst_party"("marketing_user_id");

-- CreateIndex
CREATE INDEX "sys_user_reports_to_id_idx" ON "sys_user"("reports_to_id");

-- AddForeignKey
ALTER TABLE "sys_user" ADD CONSTRAINT "sys_user_reports_to_id_fkey" FOREIGN KEY ("reports_to_id") REFERENCES "sys_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_marketing_user_id_fkey" FOREIGN KEY ("marketing_user_id") REFERENCES "sys_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation" ADD CONSTRAINT "sal_quotation_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation" ADD CONSTRAINT "sal_quotation_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation" ADD CONSTRAINT "sal_quotation_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "mst_payment_term"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation" ADD CONSTRAINT "sal_quotation_quote_by_id_fkey" FOREIGN KEY ("quote_by_id") REFERENCES "sys_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation_line" ADD CONSTRAINT "sal_quotation_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sal_quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation_line" ADD CONSTRAINT "sal_quotation_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation_line" ADD CONSTRAINT "sal_quotation_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_quotation_line" ADD CONSTRAINT "sal_quotation_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma" ADD CONSTRAINT "sal_proforma_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma" ADD CONSTRAINT "sal_proforma_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma" ADD CONSTRAINT "sal_proforma_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "mst_payment_term"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma" ADD CONSTRAINT "sal_proforma_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "sal_quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma_line" ADD CONSTRAINT "sal_proforma_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sal_proforma"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma_line" ADD CONSTRAINT "sal_proforma_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma_line" ADD CONSTRAINT "sal_proforma_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_proforma_line" ADD CONSTRAINT "sal_proforma_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Status codes (06 common set) and document rules the database refuses on its own.
ALTER TABLE "sal_quotation" ADD CONSTRAINT "sal_quotation_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CL', 'CN'));
ALTER TABLE "sal_proforma" ADD CONSTRAINT "sal_proforma_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CL', 'CN'));
ALTER TABLE "sal_quotation" ADD CONSTRAINT "sal_quotation_revision_check" CHECK ("revision" >= 0);
ALTER TABLE "sal_quotation_line" ADD CONSTRAINT "sal_quotation_line_qty_check" CHECK ("qty" > 0 AND "list_rate" >= 0 AND "disc_pct" >= 0 AND "disc_pct" <= 100);
ALTER TABLE "sal_proforma_line" ADD CONSTRAINT "sal_proforma_line_qty_check" CHECK ("qty" > 0 AND "list_rate" >= 0 AND "disc_pct" >= 0 AND "disc_pct" <= 100);
ALTER TABLE "sys_user" ADD CONSTRAINT "sys_user_reports_to_self_check" CHECK ("reports_to_id" IS NULL OR "reports_to_id" <> "id");

-- Sales scope (05): the seeded Sales role of every company sees only its own parties. Editable in Role Master.
UPDATE "sys_role" SET "own_parties_only" = true WHERE "key" = 'sales';

-- No new permission keys: sal.quotation.* and sal.proforma.* are already in the catalog and every Admin role holds
-- them (migration role_keys_and_catalog). My work is open to every signed-in user (05 base access).
