-- AlterTable
ALTER TABLE "sys_branch" ADD COLUMN     "godown_default_id" UUID;

-- AlterTable
ALTER TABLE "ord_stock_block" ADD COLUMN     "restored_at" TIMESTAMP(3),
ADD COLUMN     "used_doc_id" UUID,
ADD COLUMN     "used_doc_type" TEXT,
ADD COLUMN     "used_qty" DECIMAL(18,4);

-- AlterTable
ALTER TABLE "dis_invoice_line" ADD COLUMN     "godown_id" UUID,
ADD COLUMN     "location_id" UUID;

-- AlterTable
ALTER TABLE "dis_challan_line" ADD COLUMN     "godown_id" UUID,
ADD COLUMN     "location_id" UUID;

-- CreateTable
CREATE TABLE "sto_stock_journal" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "adjust_reason" TEXT NOT NULL,
    "remarks" TEXT,
    "total_in" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_out" DECIMAL(18,4) NOT NULL DEFAULT 0,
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

    CONSTRAINT "sto_stock_journal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_stock_journal_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "location_id" UUID,
    "stock_type" TEXT NOT NULL DEFAULT 'FRESH',
    "direction" INTEGER NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_stock_journal_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sto_stock_journal_tenant_id_branch_id_fy_code_status_idx" ON "sto_stock_journal"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sto_stock_journal_branch_id_idx" ON "sto_stock_journal"("branch_id");

-- CreateIndex
CREATE INDEX "sto_stock_journal_voucher_type_id_idx" ON "sto_stock_journal"("voucher_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_stock_journal_tenant_id_branch_id_doc_no_key" ON "sto_stock_journal"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sto_stock_journal_line_item_id_idx" ON "sto_stock_journal_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_stock_journal_line_godown_id_idx" ON "sto_stock_journal_line"("godown_id");

-- CreateIndex
CREATE INDEX "sto_stock_journal_line_location_id_idx" ON "sto_stock_journal_line"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_stock_journal_line_doc_id_seq_key" ON "sto_stock_journal_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sys_branch_godown_default_id_idx" ON "sys_branch"("godown_default_id");

-- CreateIndex
CREATE INDEX "ord_stock_block_tenant_id_used_doc_id_idx" ON "ord_stock_block"("tenant_id", "used_doc_id");

-- CreateIndex
CREATE INDEX "dis_invoice_line_godown_id_idx" ON "dis_invoice_line"("godown_id");

-- CreateIndex
CREATE INDEX "dis_invoice_line_location_id_idx" ON "dis_invoice_line"("location_id");

-- CreateIndex
CREATE INDEX "dis_challan_line_godown_id_idx" ON "dis_challan_line"("godown_id");

-- CreateIndex
CREATE INDEX "dis_challan_line_location_id_idx" ON "dis_challan_line"("location_id");

-- AddForeignKey
ALTER TABLE "sys_branch" ADD CONSTRAINT "sys_branch_godown_default_id_fkey" FOREIGN KEY ("godown_default_id") REFERENCES "mst_godown"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan_line" ADD CONSTRAINT "dis_challan_line_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dis_challan_line" ADD CONSTRAINT "dis_challan_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_journal" ADD CONSTRAINT "sto_stock_journal_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_journal" ADD CONSTRAINT "sto_stock_journal_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_journal_line" ADD CONSTRAINT "sto_stock_journal_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sto_stock_journal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_journal_line" ADD CONSTRAINT "sto_stock_journal_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_journal_line" ADD CONSTRAINT "sto_stock_journal_line_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_journal_line" ADD CONSTRAINT "sto_stock_journal_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Checks (values in packages/shared stock.ts)
ALTER TABLE "sto_stock_journal" ADD CONSTRAINT "sto_stock_journal_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "sto_stock_journal" ADD CONSTRAINT "sto_stock_journal_issued_check" CHECK ("status" NOT IN ('AU') OR "doc_no" IS NOT NULL);
ALTER TABLE "sto_stock_journal" ADD CONSTRAINT "sto_stock_journal_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "sto_stock_journal" ADD CONSTRAINT "sto_stock_journal_reason_check" CHECK (length(trim("adjust_reason")) > 0);
ALTER TABLE "sto_stock_journal_line" ADD CONSTRAINT "sto_stock_journal_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0 AND "value" >= 0);
ALTER TABLE "sto_stock_journal_line" ADD CONSTRAINT "sto_stock_journal_line_direction_check" CHECK ("direction" IN (1, -1));
ALTER TABLE "sto_stock_journal_line" ADD CONSTRAINT "sto_stock_journal_line_stock_type_check" CHECK ("stock_type" IN ('FRESH', 'QC_HOLD', 'REJECTED'));
ALTER TABLE "ord_stock_block" ADD CONSTRAINT "ord_stock_block_used_check" CHECK ("used_doc_id" IS NULL OR ("used_doc_type" IS NOT NULL AND "used_qty" > 0));

-- The stock journal is the screen of the standard "adjusts" voucher type (STANDARD_VOUCHER_TYPES).
UPDATE "sys_voucher_type" SET "doc_type" = 'sto.stock_journal' WHERE "code" = 'AD' AND "doc_type" IS NULL;

-- Every branch gets a main godown: its first active godown by code (changed on the Branches page). Dispatch lines
-- default to it. Older challan and invoice lines keep no godown and take stock as before.
UPDATE "sys_branch" b SET "godown_default_id" = (
  SELECT g."id" FROM "mst_godown" g WHERE g."branch_id" = b."id" AND g."tenant_id" = b."tenant_id" AND g."is_active" ORDER BY g."code" LIMIT 1
) WHERE b."godown_default_id" IS NULL;

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sto.stock_journal.view'), ('sto.stock_journal.create'), ('sto.stock_journal.edit'), ('sto.stock_journal.approve'),
  ('sto.stock_journal.cancel'), ('sto.stock_journal.export'), ('sto.stock_journal.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Stores role starts as a new company's does (defaultRolePermissions): the stock journal to work with
-- (approve and cancel are control actions an admin grants in Role Master). Only seeded roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sto.stock_journal.view'), ('sto.stock_journal.create'), ('sto.stock_journal.edit'), ('sto.stock_journal.export'), ('sto.stock_journal.print')
) AS k("permission")
WHERE r."key" = 'stores' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
