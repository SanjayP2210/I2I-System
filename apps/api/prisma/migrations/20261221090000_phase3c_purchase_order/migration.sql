-- AlterTable
ALTER TABLE "pur_indent_line" ADD COLUMN     "po_auth_qty" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "mst_item_vendor_price" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "currency_id" UUID,
    "rate" DECIMAL(18,4) NOT NULL,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "vendor_part_code" TEXT,
    "remarks" TEXT,
    "approval_status" TEXT NOT NULL DEFAULT 'SUBMITTED',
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

    CONSTRAINT "mst_item_vendor_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pur_po" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_address" TEXT,
    "vendor_gstin" TEXT,
    "po_type" TEXT NOT NULL DEFAULT 'GENERAL',
    "tax_type" TEXT NOT NULL DEFAULT 'GST',
    "intra_state" BOOLEAN NOT NULL DEFAULT true,
    "ref_no" TEXT,
    "ref_date" DATE,
    "required_date" DATE,
    "delivery_date" DATE,
    "qc_type" TEXT NOT NULL DEFAULT 'OWN',
    "currency_id" UUID,
    "currency_rate" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "payment_term_id" UUID,
    "order_id" UUID,
    "machine_details" TEXT,
    "terms" JSONB NOT NULL DEFAULT '[]',
    "remarks" TEXT,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "sub_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "non_taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMP(3),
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

    CONSTRAINT "pur_po_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pur_po_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "hsn_id" UUID,
    "indent_line_id" UUID,
    "vendor_price_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "grn_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "disc_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "net_rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gst_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE',
    "cgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "delivery_days" INTEGER,
    "due_date" DATE,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "pur_po_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mst_item_vendor_price_tenant_id_item_id_idx" ON "mst_item_vendor_price"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "mst_item_vendor_price_vendor_id_idx" ON "mst_item_vendor_price"("vendor_id");

-- CreateIndex
CREATE INDEX "mst_item_vendor_price_item_id_idx" ON "mst_item_vendor_price"("item_id");

-- CreateIndex
CREATE INDEX "mst_item_vendor_price_uom_id_idx" ON "mst_item_vendor_price"("uom_id");

-- CreateIndex
CREATE INDEX "mst_item_vendor_price_currency_id_idx" ON "mst_item_vendor_price"("currency_id");

-- CreateIndex
CREATE INDEX "mst_item_vendor_price_tenant_id_approval_status_idx" ON "mst_item_vendor_price"("tenant_id", "approval_status");

-- CreateIndex
CREATE INDEX "pur_po_tenant_id_branch_id_fy_code_status_idx" ON "pur_po"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "pur_po_branch_id_idx" ON "pur_po"("branch_id");

-- CreateIndex
CREATE INDEX "pur_po_vendor_id_idx" ON "pur_po"("vendor_id");

-- CreateIndex
CREATE INDEX "pur_po_currency_id_idx" ON "pur_po"("currency_id");

-- CreateIndex
CREATE INDEX "pur_po_payment_term_id_idx" ON "pur_po"("payment_term_id");

-- CreateIndex
CREATE INDEX "pur_po_order_id_idx" ON "pur_po"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "pur_po_tenant_id_branch_id_doc_no_key" ON "pur_po"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "pur_po_line_tenant_id_item_id_idx" ON "pur_po_line"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "pur_po_line_item_id_idx" ON "pur_po_line"("item_id");

-- CreateIndex
CREATE INDEX "pur_po_line_uom_id_idx" ON "pur_po_line"("uom_id");

-- CreateIndex
CREATE INDEX "pur_po_line_hsn_id_idx" ON "pur_po_line"("hsn_id");

-- CreateIndex
CREATE INDEX "pur_po_line_indent_line_id_idx" ON "pur_po_line"("indent_line_id");

-- CreateIndex
CREATE INDEX "pur_po_line_vendor_price_id_idx" ON "pur_po_line"("vendor_price_id");

-- CreateIndex
CREATE UNIQUE INDEX "pur_po_line_doc_id_seq_key" ON "pur_po_line"("doc_id", "seq");

-- AddForeignKey
ALTER TABLE "mst_item_vendor_price" ADD CONSTRAINT "mst_item_vendor_price_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_item_vendor_price" ADD CONSTRAINT "mst_item_vendor_price_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_item_vendor_price" ADD CONSTRAINT "mst_item_vendor_price_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_item_vendor_price" ADD CONSTRAINT "mst_item_vendor_price_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "mst_currency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "mst_currency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "mst_payment_term"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "pur_po"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_indent_line_id_fkey" FOREIGN KEY ("indent_line_id") REFERENCES "pur_indent_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_vendor_price_id_fkey" FOREIGN KEY ("vendor_price_id") REFERENCES "mst_item_vendor_price"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- Checks (values in packages/shared purchase-order.ts, master-approval.ts and tax-category.ts)
ALTER TABLE "pur_indent_line" ADD CONSTRAINT "pur_indent_line_po_auth_qty_check" CHECK ("po_auth_qty" >= 0 AND "po_auth_qty" <= "po_qty");
ALTER TABLE "mst_item_vendor_price" ADD CONSTRAINT "mst_item_vendor_price_check" CHECK ("rate" >= 0 AND "min_qty" >= 0 AND ("valid_to" IS NULL OR "valid_to" >= "valid_from"));
ALTER TABLE "mst_item_vendor_price" ADD CONSTRAINT "mst_item_vendor_price_approval_status_check" CHECK ("approval_status" IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'));
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN', 'CL'));
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_type_check" CHECK ("po_type" IN ('GENERAL', 'JOB_WORK', 'SERVICE', 'CAPITAL'));
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_tax_type_check" CHECK ("tax_type" IN ('GST', 'NO_GST'));
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_qc_type_check" CHECK ("qc_type" IN ('OWN', 'SUPPLIER'));
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_currency_rate_check" CHECK ("currency_rate" > 0);
ALTER TABLE "pur_po" ADD CONSTRAINT "pur_po_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_qty_check" CHECK ("qty" > 0 AND "grn_qty" >= 0 AND "rate" >= 0 AND "disc_pct" >= 0 AND "disc_pct" <= 100);
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));

-- Purchase orders now run per branch with the branch code ({T}/{B}/G/POI/{FY}/nnnn); a series not used yet takes the new pattern.
UPDATE "sys_number_series" SET "pattern" = '{T}/{B}/G/POI/{FY}/{N:4}' WHERE "doc_type" = 'POI' AND "next_no" = "start_no" AND "pattern" = '{T}/G/POI/{FY}/{N:4}';

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('mst.vendor_price.view'), ('mst.vendor_price.create'), ('mst.vendor_price.edit'), ('mst.vendor_price.approve'), ('mst.vendor_price.export'), ('mst.vendor_price.print'),
  ('pur.po.view'), ('pur.po.create'), ('pur.po.edit'), ('pur.po.approve'), ('pur.po.cancel'), ('pur.po.export'), ('pur.po.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions), only roles never saved in Role Master:
-- Purchase works on purchase orders and the vendor price master, picks vendors from the parties and names the sales
-- order a PO serves. Approve and cancel are control actions an admin grants in Role Master, with approval limits.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('purchase', 'pur.po.view'), ('purchase', 'pur.po.create'), ('purchase', 'pur.po.edit'), ('purchase', 'pur.po.export'), ('purchase', 'pur.po.print'),
  ('purchase', 'mst.vendor_price.view'), ('purchase', 'mst.vendor_price.create'), ('purchase', 'mst.vendor_price.edit'), ('purchase', 'mst.vendor_price.export'), ('purchase', 'mst.vendor_price.print'),
  ('purchase', 'mst.party.view'), ('purchase', 'ord.order.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
