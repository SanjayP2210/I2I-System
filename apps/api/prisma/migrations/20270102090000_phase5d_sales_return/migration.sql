-- AlterTable
ALTER TABLE "sto_grn_line" ADD COLUMN     "sales_return_line_id" UUID;

-- AlterTable
ALTER TABLE "ser_repair_jobcard" ADD COLUMN     "sales_return_id" UUID;

-- CreateTable
CREATE TABLE "ser_sales_return" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "service_request_id" UUID,
    "return_reason" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "customer_ref" TEXT,
    "remarks" TEXT,
    "total_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "order_id" UUID,
    "credit_note_id" UUID,
    "settled_on" DATE,
    "settled_by" UUID,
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

    CONSTRAINT "ser_sales_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ser_sales_return_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "invoice_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "serial_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ser_sales_return_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ser_sales_return_order_id_key" ON "ser_sales_return"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_sales_return_credit_note_id_key" ON "ser_sales_return"("credit_note_id");

-- CreateIndex
CREATE INDEX "ser_sales_return_tenant_id_branch_id_fy_code_status_idx" ON "ser_sales_return"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "ser_sales_return_branch_id_idx" ON "ser_sales_return"("branch_id");

-- CreateIndex
CREATE INDEX "ser_sales_return_party_id_idx" ON "ser_sales_return"("party_id");

-- CreateIndex
CREATE INDEX "ser_sales_return_invoice_id_idx" ON "ser_sales_return"("invoice_id");

-- CreateIndex
CREATE INDEX "ser_sales_return_service_request_id_idx" ON "ser_sales_return"("service_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_sales_return_tenant_id_branch_id_doc_no_key" ON "ser_sales_return"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "ser_sales_return_line_invoice_line_id_idx" ON "ser_sales_return_line"("invoice_line_id");

-- CreateIndex
CREATE INDEX "ser_sales_return_line_item_id_idx" ON "ser_sales_return_line"("item_id");

-- CreateIndex
CREATE INDEX "ser_sales_return_line_uom_id_idx" ON "ser_sales_return_line"("uom_id");

-- CreateIndex
CREATE INDEX "ser_sales_return_line_serial_id_idx" ON "ser_sales_return_line"("serial_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_sales_return_line_doc_id_seq_key" ON "ser_sales_return_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sto_grn_line_sales_return_line_id_idx" ON "sto_grn_line"("sales_return_line_id");

-- CreateIndex
CREATE INDEX "ser_repair_jobcard_sales_return_id_idx" ON "ser_repair_jobcard"("sales_return_id");

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_sales_return_line_id_fkey" FOREIGN KEY ("sales_return_line_id") REFERENCES "ser_sales_return_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_repair_jobcard" ADD CONSTRAINT "ser_repair_jobcard_sales_return_id_fkey" FOREIGN KEY ("sales_return_id") REFERENCES "ser_sales_return"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "dis_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_service_request_id_fkey" FOREIGN KEY ("service_request_id") REFERENCES "ser_service_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_credit_note_id_fkey" FOREIGN KEY ("credit_note_id") REFERENCES "acc_note"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return_line" ADD CONSTRAINT "ser_sales_return_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "ser_sales_return"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return_line" ADD CONSTRAINT "ser_sales_return_line_invoice_line_id_fkey" FOREIGN KEY ("invoice_line_id") REFERENCES "dis_invoice_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return_line" ADD CONSTRAINT "ser_sales_return_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return_line" ADD CONSTRAINT "ser_sales_return_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_sales_return_line" ADD CONSTRAINT "ser_sales_return_line_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "dis_dispatch_serial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (values in packages/shared aftersales.ts)
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'CL', 'RJ', 'CN'));
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_reason_check" CHECK ("return_reason" IN ('DAMAGED', 'WRONG_ITEM', 'QUALITY', 'EXCESS', 'OTHER'));
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_decision_check" CHECK ("decision" IN ('REPLACE', 'REPAIR', 'CREDIT'));
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_settled_check" CHECK ("status" <> 'CL' OR "settled_on" IS NOT NULL);
ALTER TABLE "ser_sales_return" ADD CONSTRAINT "ser_sales_return_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "ser_sales_return_line" ADD CONSTRAINT "ser_sales_return_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0 AND "amount" >= 0 AND ("serial_id" IS NULL OR "qty" = 1));

-- Goods a customer sends back come in through their own voucher type (on the GRN series), on QC hold.
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", 'SRN', 'Sales return inward', 'GR', 'sto.grn', '1', true FROM "sys_tenant" t
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- admin-grant:begin
-- ser.sales_return.* is in the catalog since role_keys_and_catalog; re-asserted now that the screen is built.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('ser.sales_return.view'),
  ('ser.sales_return.create'),
  ('ser.sales_return.edit'),
  ('ser.sales_return.approve'),
  ('ser.sales_return.cancel'),
  ('ser.sales_return.export'),
  ('ser.sales_return.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles never saved in Role Master start as a new company's do (defaultRolePermissions). Approve and cancel are
-- control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('service', 'ser.sales_return.view'),
  ('service', 'ser.sales_return.create'),
  ('service', 'ser.sales_return.edit'),
  ('service', 'ser.sales_return.export'),
  ('service', 'ser.sales_return.print'),
  ('sales', 'ser.sales_return.view'),
  ('sales', 'ser.sales_return.create'),
  ('sales', 'ser.sales_return.edit'),
  ('sales', 'ser.sales_return.export'),
  ('sales', 'ser.sales_return.print'),
  ('stores', 'ser.sales_return.view'),
  ('quality', 'ser.sales_return.view'),
  ('accounts', 'ser.sales_return.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
