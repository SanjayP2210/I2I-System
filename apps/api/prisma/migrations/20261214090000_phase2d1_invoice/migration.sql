-- AlterTable
ALTER TABLE "ord_order" ADD COLUMN     "payment_status" TEXT NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "payment_status_at" TIMESTAMP(3),
ADD COLUMN     "payment_status_by" UUID,
ADD COLUMN     "payment_status_remarks" TEXT;

-- CreateTable
CREATE TABLE "ord_invoice_clearance" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "production_completed_at" TIMESTAMP(3),
    "released_by" UUID,
    "released_at" TIMESTAMP(3),
    "override" BOOLEAN NOT NULL DEFAULT false,
    "override_reason" TEXT,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ord_invoice_clearance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_override_log" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "rule" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "doc_no" TEXT,
    "approver_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sys_override_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dis_invoice" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "gstin" TEXT NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "invoice_type" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "bill_to_address" TEXT,
    "ship_to_id" UUID,
    "ship_to_address" TEXT,
    "intra_state" BOOLEAN NOT NULL DEFAULT true,
    "po_no" TEXT,
    "po_date" DATE,
    "transporter_name" TEXT,
    "transporter_gstin" TEXT,
    "transport_mode" TEXT,
    "vehicle_no" TEXT,
    "lr_no" TEXT,
    "lr_date" DATE,
    "remarks" TEXT,
    "sub_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "invoice_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "irn" TEXT,
    "ack_no" TEXT,
    "eway_no" TEXT,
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

    CONSTRAINT "dis_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dis_invoice_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "order_line_id" UUID NOT NULL,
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
    "serial_nos" TEXT,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "dis_invoice_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ord_invoice_clearance_order_id_key" ON "ord_invoice_clearance"("order_id");

-- CreateIndex
CREATE INDEX "ord_invoice_clearance_tenant_id_status_idx" ON "ord_invoice_clearance"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "sys_override_log_tenant_id_at_idx" ON "sys_override_log"("tenant_id", "at");

-- CreateIndex
CREATE INDEX "dis_invoice_tenant_id_branch_id_fy_code_status_idx" ON "dis_invoice"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "dis_invoice_branch_id_idx" ON "dis_invoice"("branch_id");

-- CreateIndex
CREATE INDEX "dis_invoice_order_id_idx" ON "dis_invoice"("order_id");

-- CreateIndex
CREATE INDEX "dis_invoice_party_id_idx" ON "dis_invoice"("party_id");

-- CreateIndex
CREATE INDEX "dis_invoice_ship_to_id_idx" ON "dis_invoice"("ship_to_id");

-- CreateIndex
CREATE UNIQUE INDEX "dis_invoice_tenant_id_gstin_doc_no_key" ON "dis_invoice"("tenant_id", "gstin", "doc_no");

-- CreateIndex
CREATE INDEX "dis_invoice_line_order_line_id_idx" ON "dis_invoice_line"("order_line_id");

-- CreateIndex
CREATE INDEX "dis_invoice_line_item_id_idx" ON "dis_invoice_line"("item_id");

-- CreateIndex
CREATE INDEX "dis_invoice_line_uom_id_idx" ON "dis_invoice_line"("uom_id");

-- CreateIndex
CREATE INDEX "dis_invoice_line_hsn_id_idx" ON "dis_invoice_line"("hsn_id");

-- CreateIndex
CREATE UNIQUE INDEX "dis_invoice_line_doc_id_seq_key" ON "dis_invoice_line"("doc_id", "seq");

-- AddForeignKey
ALTER TABLE "ord_invoice_clearance" ADD CONSTRAINT "ord_invoice_clearance_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_ship_to_id_fkey" FOREIGN KEY ("ship_to_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "dis_invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "ord_order_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks (values in packages/shared invoices.ts)
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_payment_status_check" CHECK ("payment_status" IN ('PENDING', 'RECEIVED', 'CREDIT_OK'));
ALTER TABLE "ord_invoice_clearance" ADD CONSTRAINT "ord_invoice_clearance_status_check" CHECK ("status" IN ('PENDING', 'RELEASED', 'OVERRIDDEN'));
ALTER TABLE "ord_invoice_clearance" ADD CONSTRAINT "ord_invoice_clearance_override_check" CHECK (NOT "override" OR ("override_reason" IS NOT NULL AND length(trim("override_reason")) > 0));
ALTER TABLE "sys_override_log" ADD CONSTRAINT "sys_override_log_reason_check" CHECK (length(trim("reason")) > 0);
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_type_check" CHECK ("invoice_type" IN ('GST_TAX', 'GST_OGS', 'GST_SERVICE', 'FREE_REPLACEMENT'));
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_doc_no_check" CHECK ("doc_no" IS NULL OR length("doc_no") <= 16);
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_issued_check" CHECK ("status" <> 'AU' OR "doc_no" IS NOT NULL);
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_qty_check" CHECK ("qty" > 0);

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('ord.payment_status.view'), ('ord.payment_status.edit')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Accounts role starts with the payment status, as a new company's does (defaultRolePermissions).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('ord.payment_status.view'), ('ord.payment_status.edit')) AS k("permission")
WHERE r."key" = 'accounts'
ON CONFLICT ("role_id", "permission") DO NOTHING;

-- Orders cleared at gate 1 before this slice enter the Invoice Clearance worklist (order.confirmed does it from now on).
INSERT INTO "ord_invoice_clearance" ("id", "tenant_id", "order_id", "status", "requested_by", "requested_at", "created_by", "updated_at")
SELECT gen_random_uuid(), o."tenant_id", o."id", 'PENDING', o."cleared_by", o."cleared_at", o."cleared_by", CURRENT_TIMESTAMP
FROM "ord_order" o
WHERE o."cleared_at" IS NOT NULL
ON CONFLICT ("order_id") DO NOTHING;
