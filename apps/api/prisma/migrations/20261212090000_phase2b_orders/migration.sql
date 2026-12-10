-- CreateTable
CREATE TABLE "ord_order" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "delivery_date" DATE,
    "party_id" UUID NOT NULL,
    "invoice_to_id" UUID,
    "delivery_address" TEXT,
    "invoice_address" TEXT,
    "po_no" TEXT,
    "po_date" DATE,
    "order_type" TEXT NOT NULL DEFAULT 'PR_STD',
    "quotation_id" UUID,
    "parent_id" UUID,
    "split_no" INTEGER,
    "dispatch_remarks" TEXT,
    "order_by_id" UUID,
    "order_by2_id" UUID,
    "payment_term_id" UUID,
    "advance_pct" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "advance_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit_days" INTEGER NOT NULL DEFAULT 0,
    "terms" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "intra_state" BOOLEAN NOT NULL DEFAULT true,
    "sub_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "draft" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'B',
    "reason" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "revisions" JSONB NOT NULL DEFAULT '[]',
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "payment_terms_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "advance_received" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "confirmed_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "clearance_remarks" TEXT,
    "cleared_by" UUID,
    "cleared_at" TIMESTAMP(3),
    "planning_released_at" TIMESTAMP(3),
    "planning_released_by" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ord_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ord_order_line" (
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
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ord_order_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ord_stock_block" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "remarks" TEXT,
    "released_at" TIMESTAMP(3),
    "released_by" UUID,
    "release_reason" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ord_stock_block_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ord_order_tenant_id_branch_id_fy_code_status_idx" ON "ord_order"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "ord_order_branch_id_idx" ON "ord_order"("branch_id");

-- CreateIndex
CREATE INDEX "ord_order_party_id_idx" ON "ord_order"("party_id");

-- CreateIndex
CREATE INDEX "ord_order_invoice_to_id_idx" ON "ord_order"("invoice_to_id");

-- CreateIndex
CREATE INDEX "ord_order_quotation_id_idx" ON "ord_order"("quotation_id");

-- CreateIndex
CREATE INDEX "ord_order_parent_id_idx" ON "ord_order"("parent_id");

-- CreateIndex
CREATE INDEX "ord_order_order_by_id_idx" ON "ord_order"("order_by_id");

-- CreateIndex
CREATE INDEX "ord_order_order_by2_id_idx" ON "ord_order"("order_by2_id");

-- CreateIndex
CREATE INDEX "ord_order_payment_term_id_idx" ON "ord_order"("payment_term_id");

-- CreateIndex
CREATE UNIQUE INDEX "ord_order_tenant_id_branch_id_doc_no_key" ON "ord_order"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "ord_order_line_item_id_idx" ON "ord_order_line"("item_id");

-- CreateIndex
CREATE INDEX "ord_order_line_uom_id_idx" ON "ord_order_line"("uom_id");

-- CreateIndex
CREATE INDEX "ord_order_line_hsn_id_idx" ON "ord_order_line"("hsn_id");

-- CreateIndex
CREATE UNIQUE INDEX "ord_order_line_doc_id_seq_key" ON "ord_order_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "ord_stock_block_tenant_id_item_id_status_idx" ON "ord_stock_block"("tenant_id", "item_id", "status");

-- CreateIndex
CREATE INDEX "ord_stock_block_order_id_idx" ON "ord_stock_block"("order_id");

-- CreateIndex
CREATE INDEX "ord_stock_block_line_id_idx" ON "ord_stock_block"("line_id");

-- CreateIndex
CREATE INDEX "ord_stock_block_item_id_idx" ON "ord_stock_block"("item_id");

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_invoice_to_id_fkey" FOREIGN KEY ("invoice_to_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "sal_quotation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_order_by_id_fkey" FOREIGN KEY ("order_by_id") REFERENCES "sys_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_order_by2_id_fkey" FOREIGN KEY ("order_by2_id") REFERENCES "sys_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "mst_payment_term"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order_line" ADD CONSTRAINT "ord_order_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "ord_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order_line" ADD CONSTRAINT "ord_order_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order_line" ADD CONSTRAINT "ord_order_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_order_line" ADD CONSTRAINT "ord_order_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_stock_block" ADD CONSTRAINT "ord_stock_block_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_stock_block" ADD CONSTRAINT "ord_stock_block_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "ord_order_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ord_stock_block" ADD CONSTRAINT "ord_stock_block_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Status codes (06: orders keep the legacy codes), order types (12 Sales reference) and rules the database refuses on its own.
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_status_check" CHECK ("status" IN ('B', 'A', 'H', 'PE', 'E', 'F', 'X', 'D', 'OB'));
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_type_check" CHECK ("order_type" IN ('PR_STD', 'PR_CUST', 'PR_ADD', 'PR_FR', 'PR_DEV', 'PR_SPARES', 'PR_RE', 'PR_OTH', 'PR_WEB', 'PR_WEB_ADD', 'PR_WEB_FR', 'PR_WEB_SS', 'PR_WEB_SPARES', 'BUS_SUP'));
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_money_check" CHECK ("advance_pct" >= 0 AND "advance_pct" <= 100 AND "credit_days" >= 0 AND "revision" >= 0 AND "advance_received" >= 0 AND "confirmed_amount" >= 0);
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_split_check" CHECK (("parent_id" IS NULL) = ("split_no" IS NULL) AND ("parent_id" IS NULL OR "parent_id" <> "id"));
ALTER TABLE "ord_order_line" ADD CONSTRAINT "ord_order_line_qty_check" CHECK ("qty" > 0 AND "list_rate" >= 0 AND "disc_pct" >= 0 AND "disc_pct" <= 100);
ALTER TABLE "ord_stock_block" ADD CONSTRAINT "ord_stock_block_status_check" CHECK ("status" IN ('ACTIVE', 'RELEASED'));
ALTER TABLE "ord_stock_block" ADD CONSTRAINT "ord_stock_block_qty_check" CHECK ("qty" > 0);
-- One order per accepted quotation from the hand-off (split children carry the same quotation, so only parents count).
CREATE UNIQUE INDEX "ord_order_quotation_once" ON "ord_order"("quotation_id") WHERE "quotation_id" IS NOT NULL AND "parent_id" IS NULL;

-- No new permission keys: ord.order.*, ord.clearance.*, ord.stock_block.* and ord.plan.* are already in the catalog
-- and every Admin role was given them by migration role_keys_and_catalog (the every-key test checks it). No grant is
-- repeated here, so a right an Admin removed in Role Master stays removed.
