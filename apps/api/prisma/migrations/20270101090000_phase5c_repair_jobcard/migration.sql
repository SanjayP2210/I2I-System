-- AlterTable
ALTER TABLE "dis_challan" ADD COLUMN     "repair_jobcard_id" UUID;

-- AlterTable
ALTER TABLE "ser_service_request" ADD COLUMN     "order_id" UUID;

-- CreateTable
CREATE TABLE "ser_repair_jobcard" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "grn_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "serial_id" UUID,
    "invoice_id" UUID,
    "service_request_id" UUID,
    "repair_type" TEXT NOT NULL,
    "warranty_status" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "warranty_end" DATE,
    "fault" TEXT NOT NULL,
    "physical_condition" TEXT,
    "missing_parts" TEXT,
    "product_remarks" TEXT,
    "remarks" TEXT,
    "total_charges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "result" TEXT,
    "test_report" TEXT,
    "conclusion" TEXT,
    "repaired_by_id" UUID,
    "repaired_on" DATE,
    "tested_by_id" UUID,
    "tested_on" DATE,
    "order_id" UUID,
    "closed_on" DATE,
    "closed_by" UUID,
    "closing_remarks" TEXT,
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

    CONSTRAINT "ser_repair_jobcard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ser_repair_jobcard_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "is_service" BOOLEAN NOT NULL DEFAULT false,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "godown_id" UUID,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ser_repair_jobcard_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ser_repair_jobcard_order_id_key" ON "ser_repair_jobcard"("order_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_tenant_id_branch_id_fy_code_status_idx" ON "ser_repair_jobcard"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_branch_id_idx" ON "ser_repair_jobcard"("branch_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_party_id_idx" ON "ser_repair_jobcard"("party_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_grn_line_id_idx" ON "ser_repair_jobcard"("grn_line_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_item_id_idx" ON "ser_repair_jobcard"("item_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_uom_id_idx" ON "ser_repair_jobcard"("uom_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_serial_id_idx" ON "ser_repair_jobcard"("serial_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_invoice_id_idx" ON "ser_repair_jobcard"("invoice_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_service_request_id_idx" ON "ser_repair_jobcard"("service_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_repair_jobcard_tenant_id_branch_id_doc_no_key" ON "ser_repair_jobcard"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_line_item_id_idx" ON "ser_repair_jobcard_line"("item_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_line_uom_id_idx" ON "ser_repair_jobcard_line"("uom_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_line_godown_id_idx" ON "ser_repair_jobcard_line"("godown_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_repair_jobcard_line_doc_id_seq_key" ON "ser_repair_jobcard_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "dis_challan_repair_jobcard_id_idx" ON "dis_challan"("repair_jobcard_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_service_request_order_id_key" ON "ser_service_request"("order_id");

-- AddForeignKey
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_repair_jobcard_id_fkey" FOREIGN KEY ("repair_jobcard_id") REFERENCES "ser_repair_jobcard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_grn_line_id_fkey" FOREIGN KEY ("grn_line_id") REFERENCES "sto_grn_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "dis_dispatch_serial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "dis_invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_service_request_id_fkey" FOREIGN KEY ("service_request_id") REFERENCES "ser_service_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard_line" ADD CONSTRAINT "ser_repair_jobcard_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "ser_repair_jobcard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard_line" ADD CONSTRAINT "ser_repair_jobcard_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard_line" ADD CONSTRAINT "ser_repair_jobcard_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard_line" ADD CONSTRAINT "ser_repair_jobcard_line_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (values in packages/shared aftersales.ts)
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RD', 'CL', 'RJ', 'CN'));
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_type_check" CHECK ("repair_type" IN ('CHARGEABLE', 'WARRANTY'));
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_result_check" CHECK ("result" IS NULL OR "result" IN ('REPAIRED', 'NOT_REPAIRABLE'));
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_done_check" CHECK ("status" NOT IN ('RD', 'CL') OR "result" IS NOT NULL);
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_closed_check" CHECK ("status" <> 'CL' OR ("closed_on" IS NOT NULL AND "closing_remarks" IS NOT NULL));
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_qty_check" CHECK ("qty" > 0 AND "total_charges" >= 0);
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_warranty_check" CHECK ("warranty_status" IN ('IN_WARRANTY', 'OUT_OF_WARRANTY', 'UNKNOWN'));
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "ser_repair_jobcard_line" ADD CONSTRAINT "ser_repair_jobcard_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0 AND "amount" >= 0);
ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_repair_check" CHECK ("repair_jobcard_id" IS NULL OR "challan_type" = 'REPAIR_RETURN');

-- Parts of a repair leave stock through their own voucher type (12 Stores IUCC, IUCW); the job card itself moves none.
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", 'RPI', 'Repair parts issue', NULL, 'ser.repair_jobcard', '-1', true FROM "sys_tenant" t
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- admin-grant:begin
-- ser.repair_jobcard.* is in the catalog since role_keys_and_catalog; re-asserted now that the screen is built.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('ser.repair_jobcard.view'),
  ('ser.repair_jobcard.create'),
  ('ser.repair_jobcard.edit'),
  ('ser.repair_jobcard.approve'),
  ('ser.repair_jobcard.cancel'),
  ('ser.repair_jobcard.export'),
  ('ser.repair_jobcard.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles never saved in Role Master start as a new company's do (defaultRolePermissions). Approve and cancel are
-- control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('service', 'ser.repair_jobcard.view'),
  ('service', 'ser.repair_jobcard.create'),
  ('service', 'ser.repair_jobcard.edit'),
  ('service', 'ser.repair_jobcard.export'),
  ('service', 'ser.repair_jobcard.print'),
  ('service', 'sto.grn.view'),
  ('service', 'mst.godown.view'),
  ('service', 'dis.challan.view'),
  ('stores', 'ser.repair_jobcard.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
