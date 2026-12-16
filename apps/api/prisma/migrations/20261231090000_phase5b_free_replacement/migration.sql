-- CreateTable
CREATE TABLE "ser_free_replacement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "fr_type" TEXT NOT NULL,
    "service_request_id" UUID,
    "request_by_id" UUID NOT NULL,
    "delivery_address" TEXT,
    "customer_remarks" TEXT,
    "remarks" TEXT,
    "total_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "order_id" UUID,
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

    CONSTRAINT "ser_free_replacement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ser_free_replacement_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "serial_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "warranty_status" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "warranty_end" DATE,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ser_free_replacement_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ser_free_replacement_order_id_key" ON "ser_free_replacement"("order_id");

-- CreateIndex
CREATE INDEX "ser_free_replacement_tenant_id_branch_id_fy_code_status_idx" ON "ser_free_replacement"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "ser_free_replacement_branch_id_idx" ON "ser_free_replacement"("branch_id");

-- CreateIndex
CREATE INDEX "ser_free_replacement_party_id_idx" ON "ser_free_replacement"("party_id");

-- CreateIndex
CREATE INDEX "ser_free_replacement_invoice_id_idx" ON "ser_free_replacement"("invoice_id");

-- CreateIndex
CREATE INDEX "ser_free_replacement_service_request_id_idx" ON "ser_free_replacement"("service_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_free_replacement_tenant_id_branch_id_doc_no_key" ON "ser_free_replacement"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "ser_free_replacement_line_item_id_idx" ON "ser_free_replacement_line"("item_id");

-- CreateIndex
CREATE INDEX "ser_free_replacement_line_uom_id_idx" ON "ser_free_replacement_line"("uom_id");

-- CreateIndex
CREATE INDEX "ser_free_replacement_line_serial_id_idx" ON "ser_free_replacement_line"("serial_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_free_replacement_line_doc_id_seq_key" ON "ser_free_replacement_line"("doc_id", "seq");

-- AddForeignKey
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "dis_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_service_request_id_fkey" FOREIGN KEY ("service_request_id") REFERENCES "ser_service_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement_line" ADD CONSTRAINT "ser_free_replacement_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "ser_free_replacement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement_line" ADD CONSTRAINT "ser_free_replacement_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement_line" ADD CONSTRAINT "ser_free_replacement_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_free_replacement_line" ADD CONSTRAINT "ser_free_replacement_line_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "dis_dispatch_serial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (values in packages/shared aftersales.ts)
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_type_check" CHECK ("fr_type" IN ('WARRANTY', 'ADDITIONAL'));
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_order_check" CHECK ("status" <> 'AU' OR "order_id" IS NOT NULL);
ALTER TABLE "ser_free_replacement" ADD CONSTRAINT "ser_free_replacement_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "ser_free_replacement_line" ADD CONSTRAINT "ser_free_replacement_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0 AND "amount" >= 0 AND ("serial_id" IS NULL OR "qty" = 1));
ALTER TABLE "ser_free_replacement_line" ADD CONSTRAINT "ser_free_replacement_line_warranty_check" CHECK ("warranty_status" IN ('IN_WARRANTY', 'OUT_OF_WARRANTY', 'UNKNOWN'));

-- admin-grant:begin
-- ser.free_replacement.* is in the catalog since role_keys_and_catalog; re-asserted now that the screen is built.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('ser.free_replacement.view'),
  ('ser.free_replacement.create'),
  ('ser.free_replacement.edit'),
  ('ser.free_replacement.approve'),
  ('ser.free_replacement.cancel'),
  ('ser.free_replacement.export'),
  ('ser.free_replacement.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles never saved in Role Master start as a new company's do (defaultRolePermissions). Approve and cancel are
-- control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('service', 'ser.free_replacement.view'),
  ('service', 'ser.free_replacement.create'),
  ('service', 'ser.free_replacement.edit'),
  ('service', 'ser.free_replacement.export'),
  ('service', 'ser.free_replacement.print')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
