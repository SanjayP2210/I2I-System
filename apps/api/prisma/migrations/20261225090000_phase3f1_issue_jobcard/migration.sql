-- AlterTable
ALTER TABLE "sto_requisition" ADD COLUMN     "job_card_id" UUID;

-- AlterTable
ALTER TABLE "sto_issue" ADD COLUMN     "approval_step" INTEGER,
ADD COLUMN     "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "auth_at" TIMESTAMP(3),
ADD COLUMN     "auth_by" UUID,
ADD COLUMN     "cancelled_at" TIMESTAMP(3),
ADD COLUMN     "cancelled_by" UUID,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "issue_to" TEXT,
ADD COLUMN     "job_card_id" UUID,
ADD COLUMN     "order_id" UUID,
ADD COLUMN     "prod_order_id" UUID,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "serial_nos" TEXT,
ADD COLUMN     "submitted_at" TIMESTAMP(3),
ADD COLUMN     "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "total_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "voucher_type_id" UUID;

-- AlterTable
ALTER TABLE "sto_issue_line" ADD COLUMN     "job_card_line_id" UUID,
ADD COLUMN     "location_id" UUID,
ADD COLUMN     "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "remarks" TEXT,
ADD COLUMN     "returned_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "stock_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "stock_type" TEXT NOT NULL DEFAULT 'FRESH',
ADD COLUMN     "value" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "sto_issue_return" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "issue_id" UUID,
    "job_card_id" UUID,
    "prod_order_id" UUID,
    "order_id" UUID,
    "godown_id" UUID NOT NULL,
    "return_from" TEXT,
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
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_issue_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_issue_return_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "purpose" TEXT NOT NULL,
    "issue_line_id" UUID,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "location_id" UUID,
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

    CONSTRAINT "sto_issue_return_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_jobcard" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "godown_id" UUID,
    "jc_type" TEXT NOT NULL DEFAULT 'IN_HOUSE',
    "prod_order_id" UUID NOT NULL,
    "parent_prod_order_id" UUID,
    "order_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "bom_id" UUID,
    "machine_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "completed_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "material_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "process_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estimated_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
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
    "completed_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_jobcard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_jobcard_material" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "qty_per" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "scrap_pct" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "required_qty" DECIMAL(18,4) NOT NULL,
    "issued_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "returned_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cost_rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "origin" TEXT NOT NULL DEFAULT 'BOM',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_jobcard_material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_jobcard_process" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "process" TEXT NOT NULL,
    "start_at" TIMESTAMP(3),
    "end_at" TIMESTAMP(3),
    "hours" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cost_rate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_jobcard_process_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sto_issue_return_tenant_id_branch_id_fy_code_status_idx" ON "sto_issue_return"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sto_issue_return_branch_id_idx" ON "sto_issue_return"("branch_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_issue_id_idx" ON "sto_issue_return"("issue_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_job_card_id_idx" ON "sto_issue_return"("job_card_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_prod_order_id_idx" ON "sto_issue_return"("prod_order_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_order_id_idx" ON "sto_issue_return"("order_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_godown_id_idx" ON "sto_issue_return"("godown_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_voucher_type_id_idx" ON "sto_issue_return"("voucher_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_issue_return_tenant_id_branch_id_doc_no_key" ON "sto_issue_return"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sto_issue_return_line_issue_line_id_idx" ON "sto_issue_return_line"("issue_line_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_line_item_id_idx" ON "sto_issue_return_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_line_uom_id_idx" ON "sto_issue_return_line"("uom_id");

-- CreateIndex
CREATE INDEX "sto_issue_return_line_location_id_idx" ON "sto_issue_return_line"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_issue_return_line_doc_id_seq_key" ON "sto_issue_return_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "prd_jobcard_tenant_id_branch_id_fy_code_status_idx" ON "prd_jobcard"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "prd_jobcard_branch_id_idx" ON "prd_jobcard"("branch_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_godown_id_idx" ON "prd_jobcard"("godown_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_prod_order_id_idx" ON "prd_jobcard"("prod_order_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_parent_prod_order_id_idx" ON "prd_jobcard"("parent_prod_order_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_order_id_idx" ON "prd_jobcard"("order_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_item_id_idx" ON "prd_jobcard"("item_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_uom_id_idx" ON "prd_jobcard"("uom_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_bom_id_idx" ON "prd_jobcard"("bom_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_machine_id_idx" ON "prd_jobcard"("machine_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_jobcard_tenant_id_branch_id_doc_no_key" ON "prd_jobcard"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "prd_jobcard_material_item_id_idx" ON "prd_jobcard_material"("item_id");

-- CreateIndex
CREATE INDEX "prd_jobcard_material_uom_id_idx" ON "prd_jobcard_material"("uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_jobcard_material_doc_id_seq_key" ON "prd_jobcard_material"("doc_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "prd_jobcard_process_doc_id_seq_key" ON "prd_jobcard_process"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sto_requisition_job_card_id_idx" ON "sto_requisition"("job_card_id");

-- CreateIndex
CREATE INDEX "sto_issue_job_card_id_idx" ON "sto_issue"("job_card_id");

-- CreateIndex
CREATE INDEX "sto_issue_prod_order_id_idx" ON "sto_issue"("prod_order_id");

-- CreateIndex
CREATE INDEX "sto_issue_order_id_idx" ON "sto_issue"("order_id");

-- CreateIndex
CREATE INDEX "sto_issue_voucher_type_id_idx" ON "sto_issue"("voucher_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_issue_tenant_id_branch_id_doc_no_key" ON "sto_issue"("tenant_id", "branch_id", "doc_no");

-- AddForeignKey
ALTER TABLE "sto_requisition" ADD CONSTRAINT "sto_requisition_job_card_id_fkey" FOREIGN KEY ("job_card_id") REFERENCES "prd_jobcard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_job_card_id_fkey" FOREIGN KEY ("job_card_id") REFERENCES "prd_jobcard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_prod_order_id_fkey" FOREIGN KEY ("prod_order_id") REFERENCES "prd_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "sto_issue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_job_card_id_fkey" FOREIGN KEY ("job_card_id") REFERENCES "prd_jobcard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_prod_order_id_fkey" FOREIGN KEY ("prod_order_id") REFERENCES "prd_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sto_issue_return"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_issue_line_id_fkey" FOREIGN KEY ("issue_line_id") REFERENCES "sto_issue_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_prod_order_id_fkey" FOREIGN KEY ("prod_order_id") REFERENCES "prd_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_parent_prod_order_id_fkey" FOREIGN KEY ("parent_prod_order_id") REFERENCES "prd_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "prd_bom"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "mst_machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard_material" ADD CONSTRAINT "prd_jobcard_material_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "prd_jobcard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard_material" ADD CONSTRAINT "prd_jobcard_material_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard_material" ADD CONSTRAINT "prd_jobcard_material_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_jobcard_process" ADD CONSTRAINT "prd_jobcard_process_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "prd_jobcard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_job_card_line_id_fkey" FOREIGN KEY ("job_card_line_id") REFERENCES "prd_jobcard_material"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- Checks (values in packages/shared shop-floor.ts)
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_totals_check" CHECK ("total_qty" >= 0 AND "total_value" >= 0);
-- Only fresh stock is issued: QC hold and rejected stock never go to production.
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_stock_type_check" CHECK ("stock_type" = 'FRESH');
-- 3b made this check with fewer columns: replaced here (a fresh database failed on the duplicate name).
ALTER TABLE "sto_issue_line" DROP CONSTRAINT IF EXISTS "sto_issue_line_qty_check";
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_qty_check" CHECK ("qty" >= 0 AND "returned_qty" >= 0 AND "returned_qty" <= "qty" AND "rate" >= 0 AND "stock_qty" >= 0);
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_kind_check" CHECK ("kind" IN ('IR', 'PR'));
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
-- An issue return comes back against an issue; a production return names its job card or production order.
ALTER TABLE "sto_issue_return" ADD CONSTRAINT "sto_issue_return_source_check" CHECK (
  ("kind" = 'IR' AND "issue_id" IS NOT NULL) OR ("kind" = 'PR' AND ("job_card_id" IS NOT NULL OR "prod_order_id" IS NOT NULL))
);
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_purpose_check" CHECK (
  "purpose" IN ('MATERIAL', 'FINISHED', 'SCRAP') AND ("purpose" <> 'MATERIAL' OR "issue_line_id" IS NOT NULL)
);
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0);
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CL', 'CN'));
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_type_check" CHECK ("jc_type" IN ('IN_HOUSE', 'SUB_ASSEMBLY'));
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "prd_jobcard" ADD CONSTRAINT "prd_jobcard_qty_check" CHECK ("qty" > 0 AND "completed_qty" >= 0 AND "completed_qty" <= "qty");
ALTER TABLE "prd_jobcard_material" ADD CONSTRAINT "prd_jobcard_material_qty_check" CHECK (
  "required_qty" >= 0 AND "issued_qty" >= 0 AND "returned_qty" >= 0 AND "qty_per" >= 0 AND "cost_rate" >= 0 AND "origin" IN ('BOM', 'ISSUE')
);
ALTER TABLE "prd_jobcard_process" ADD CONSTRAINT "prd_jobcard_process_check" CHECK ("hours" >= 0 AND "cost_rate" >= 0 AND "amount" >= 0 AND ("start_at" IS NULL OR "end_at" IS NULL OR "end_at" > "start_at"));

-- Issue and production returns have their own screen now (sto.issue_return); a company's changed types keep their values.
UPDATE "sys_voucher_type" SET "doc_type" = 'sto.issue_return' WHERE "code" IN ('IR', 'PR') AND "is_standard" = true AND "doc_type" = 'sto.issue';

-- admin-grant:begin
-- New keys prd.jobcard.* and sto.issue_return.*; sto.issue.* is in the catalog since role_keys_and_catalog and is
-- re-asserted here for every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('prd.jobcard.view'), ('prd.jobcard.create'), ('prd.jobcard.edit'), ('prd.jobcard.approve'), ('prd.jobcard.cancel'), ('prd.jobcard.export'), ('prd.jobcard.print'),
  ('sto.issue_return.view'), ('sto.issue_return.create'), ('sto.issue_return.edit'), ('sto.issue_return.approve'), ('sto.issue_return.cancel'), ('sto.issue_return.export'), ('sto.issue_return.print'),
  ('sto.issue.view'), ('sto.issue.create'), ('sto.issue.edit'), ('sto.issue.approve'), ('sto.issue.cancel'), ('sto.issue.export'), ('sto.issue.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions), only roles never saved in Role Master:
-- Production works on job cards and production returns and sees the issues made for them; Stores works on issues and
-- returns and sees job cards. Approve and cancel are control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('production', 'prd.jobcard.view'), ('production', 'prd.jobcard.create'), ('production', 'prd.jobcard.edit'), ('production', 'prd.jobcard.export'), ('production', 'prd.jobcard.print'),
  ('production', 'sto.issue_return.view'), ('production', 'sto.issue_return.create'), ('production', 'sto.issue_return.edit'), ('production', 'sto.issue_return.export'), ('production', 'sto.issue_return.print'),
  ('production', 'sto.issue.view'),
  ('stores', 'sto.issue_return.view'), ('stores', 'sto.issue_return.create'), ('stores', 'sto.issue_return.edit'), ('stores', 'sto.issue_return.export'), ('stores', 'sto.issue_return.print'),
  ('stores', 'prd.jobcard.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
