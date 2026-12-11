-- AlterTable
ALTER TABLE "dis_invoice" ADD COLUMN     "ack_date" TIMESTAMP(3),
ADD COLUMN     "challan_id" UUID,
ADD COLUMN     "einvoice_status" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN     "eway_date" TIMESTAMP(3),
ADD COLUMN     "eway_valid_until" TIMESTAMP(3),
ADD COLUMN     "irn_at" TIMESTAMP(3),
ADD COLUMN     "irn_cancelled_at" TIMESTAMP(3),
ADD COLUMN     "signed_qr" TEXT;

-- AlterTable
ALTER TABLE "dis_invoice_line" ADD COLUMN     "challan_line_id" UUID;

-- CreateTable
CREATE TABLE "dis_challan" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "challan_type" TEXT NOT NULL,
    "order_id" UUID,
    "party_id" UUID NOT NULL,
    "ship_to_address" TEXT,
    "transporter_name" TEXT,
    "vehicle_no" TEXT,
    "lr_no" TEXT,
    "lr_date" DATE,
    "eway_no" TEXT,
    "remarks" TEXT,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "dis_challan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dis_challan_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "order_line_id" UUID,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "description" TEXT,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "dis_challan_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dis_dispatch_serial" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "item_id" UUID NOT NULL,
    "serial_no" TEXT NOT NULL,
    "party_id" UUID NOT NULL,
    "challan_line_id" UUID,
    "invoice_line_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'LIVE',
    "released_reason" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "dis_dispatch_serial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "int_gsp_credential" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "secret_enc" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "int_gsp_credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "int_einvoice_log" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "operation" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL,
    "request" JSONB,
    "response" JSONB,
    "error" TEXT,
    "irn" TEXT,
    "ack_no" TEXT,
    "ack_date" TIMESTAMP(3),
    "signed_qr" TEXT,
    "eway_no" TEXT,
    "eway_date" TIMESTAMP(3),
    "eway_valid_until" TIMESTAMP(3),
    "queued_by" UUID,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "int_einvoice_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dis_challan_tenant_id_branch_id_fy_code_status_idx" ON "dis_challan"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "dis_challan_branch_id_idx" ON "dis_challan"("branch_id");

-- CreateIndex
CREATE INDEX "dis_challan_order_id_idx" ON "dis_challan"("order_id");

-- CreateIndex
CREATE INDEX "dis_challan_party_id_idx" ON "dis_challan"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "dis_challan_tenant_id_branch_id_doc_no_key" ON "dis_challan"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "dis_challan_line_order_line_id_idx" ON "dis_challan_line"("order_line_id");

-- CreateIndex
CREATE INDEX "dis_challan_line_item_id_idx" ON "dis_challan_line"("item_id");

-- CreateIndex
CREATE INDEX "dis_challan_line_uom_id_idx" ON "dis_challan_line"("uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "dis_challan_line_doc_id_seq_key" ON "dis_challan_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "dis_dispatch_serial_tenant_id_serial_no_idx" ON "dis_dispatch_serial"("tenant_id", "serial_no");

-- CreateIndex
CREATE INDEX "dis_dispatch_serial_tenant_id_branch_id_fy_code_idx" ON "dis_dispatch_serial"("tenant_id", "branch_id", "fy_code");

-- CreateIndex
CREATE INDEX "dis_dispatch_serial_item_id_idx" ON "dis_dispatch_serial"("item_id");

-- CreateIndex
CREATE INDEX "dis_dispatch_serial_party_id_idx" ON "dis_dispatch_serial"("party_id");

-- CreateIndex
CREATE INDEX "dis_dispatch_serial_challan_line_id_idx" ON "dis_dispatch_serial"("challan_line_id");

-- CreateIndex
CREATE INDEX "dis_dispatch_serial_invoice_line_id_idx" ON "dis_dispatch_serial"("invoice_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "int_gsp_credential_tenant_id_key" ON "int_gsp_credential"("tenant_id");

-- CreateIndex
CREATE INDEX "int_einvoice_log_tenant_id_status_idx" ON "int_einvoice_log"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "int_einvoice_log_invoice_id_idx" ON "int_einvoice_log"("invoice_id");

-- CreateIndex
CREATE INDEX "dis_invoice_challan_id_idx" ON "dis_invoice"("challan_id");

-- CreateIndex
CREATE INDEX "dis_invoice_tenant_id_einvoice_status_idx" ON "dis_invoice"("tenant_id", "einvoice_status");

-- CreateIndex
CREATE INDEX "dis_invoice_line_challan_line_id_idx" ON "dis_invoice_line"("challan_line_id");

-- AddForeignKey
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_challan_id_fkey" FOREIGN KEY ("challan_id") REFERENCES "dis_challan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_challan_line_id_fkey" FOREIGN KEY ("challan_line_id") REFERENCES "dis_challan_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan_line" ADD CONSTRAINT "dis_challan_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "dis_challan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan_line" ADD CONSTRAINT "dis_challan_line_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "ord_order_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan_line" ADD CONSTRAINT "dis_challan_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan_line" ADD CONSTRAINT "dis_challan_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_challan_line_id_fkey" FOREIGN KEY ("challan_line_id") REFERENCES "dis_challan_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_invoice_line_id_fkey" FOREIGN KEY ("invoice_line_id") REFERENCES "dis_invoice_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "int_einvoice_log" ADD CONSTRAINT "int_einvoice_log_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "dis_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks (values in packages/shared dispatch.ts)
ALTER TABLE "dis_invoice" ADD CONSTRAINT "dis_invoice_einvoice_status_check" CHECK ("einvoice_status" IN ('NOT_REQUIRED', 'PENDING', 'GENERATED', 'FAILED', 'CANCEL_PENDING', 'CANCELLED', 'CANCEL_FAILED'));
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_type_check" CHECK ("challan_type" IN ('AGAINST_ORDER', 'SAMPLE', 'RETURNABLE', 'REPAIR_RETURN'));
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_order_check" CHECK ("challan_type" <> 'AGAINST_ORDER' OR "order_id" IS NOT NULL);
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_issued_check" CHECK ("status" <> 'AU' OR "doc_no" IS NOT NULL);
ALTER TABLE "dis_challan_line" ADD CONSTRAINT "dis_challan_line_qty_check" CHECK ("qty" > 0);
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_status_check" CHECK ("status" IN ('LIVE', 'RELEASED'));
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_no_check" CHECK (length(trim("serial_no")) BETWEEN 1 AND 60 AND "serial_no" = upper(trim("serial_no")));
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_doc_check" CHECK ("challan_line_id" IS NOT NULL OR "invoice_line_id" IS NOT NULL);
ALTER TABLE "int_einvoice_log" ADD CONSTRAINT "int_einvoice_log_operation_check" CHECK ("operation" IN ('GENERATE', 'CANCEL'));
ALTER TABLE "int_einvoice_log" ADD CONSTRAINT "int_einvoice_log_status_check" CHECK ("status" IN ('QUEUED', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED'));

-- A serial number of an item is dispatched once: one LIVE row per company, item and serial (a cancelled document releases it).
CREATE UNIQUE INDEX "dis_dispatch_serial_live_key" ON "dis_dispatch_serial"("tenant_id", "item_id", "serial_no") WHERE "status" = 'LIVE';

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('dis.einvoice.view'), ('dis.einvoice.create'), ('dis.einvoice.cancel')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Dispatch and billing role starts with view and retry, as a new company's does (defaultRolePermissions:
-- cancel is a control action an admin grants in Role Master). Only seeded roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('dis.einvoice.view'), ('dis.einvoice.create')) AS k("permission")
WHERE r."key" = 'billing' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
