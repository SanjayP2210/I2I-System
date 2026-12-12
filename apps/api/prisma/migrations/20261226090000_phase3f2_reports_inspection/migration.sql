-- AlterTable
ALTER TABLE "sto_issue_return_line" ADD COLUMN     "scrap_of_item_id" UUID,
ADD COLUMN     "scrap_of_qty" DECIMAL(18,4);

-- CreateTable
CREATE TABLE "qc_inspection" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "shift" TEXT NOT NULL DEFAULT 'GENERAL',
    "subject" TEXT NOT NULL DEFAULT 'ITEM',
    "item_id" UUID,
    "process" TEXT,
    "machine_id" UUID,
    "job_card_id" UUID,
    "prod_order_id" UUID,
    "inspector_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "result" TEXT NOT NULL DEFAULT 'PASS',
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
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

    CONSTRAINT "qc_inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qc_inspection_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "parameter" TEXT NOT NULL,
    "specification" TEXT,
    "value" TEXT,
    "result" TEXT NOT NULL,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "qc_inspection_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "qc_inspection_tenant_id_branch_id_fy_code_status_idx" ON "qc_inspection"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "qc_inspection_branch_id_idx" ON "qc_inspection"("branch_id");

-- CreateIndex
CREATE INDEX "qc_inspection_item_id_idx" ON "qc_inspection"("item_id");

-- CreateIndex
CREATE INDEX "qc_inspection_machine_id_idx" ON "qc_inspection"("machine_id");

-- CreateIndex
CREATE INDEX "qc_inspection_job_card_id_idx" ON "qc_inspection"("job_card_id");

-- CreateIndex
CREATE INDEX "qc_inspection_prod_order_id_idx" ON "qc_inspection"("prod_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "qc_inspection_tenant_id_branch_id_doc_no_key" ON "qc_inspection"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "qc_inspection_line_doc_id_seq_key" ON "qc_inspection_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sto_issue_return_line_scrap_of_item_id_idx" ON "sto_issue_return_line"("scrap_of_item_id");

-- AddForeignKey
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_scrap_of_item_id_fkey" FOREIGN KEY ("scrap_of_item_id") REFERENCES "mst_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "mst_machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_job_card_id_fkey" FOREIGN KEY ("job_card_id") REFERENCES "prd_jobcard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_prod_order_id_fkey" FOREIGN KEY ("prod_order_id") REFERENCES "prd_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inspection_line" ADD CONSTRAINT "qc_inspection_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "qc_inspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Checks (values in packages/shared stock-reports.ts and shop-floor.ts)
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_shift_check" CHECK ("shift" IN ('GENERAL', 'FIRST', 'SECOND', 'THIRD'));
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_result_check" CHECK ("result" IN ('PASS', 'FAIL') AND "failed_count" >= 0 AND "qty" >= 0);
-- An item inspection names its item, a process inspection its process, a machine inspection its machine.
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_subject_check" CHECK (
  ("subject" = 'ITEM' AND "item_id" IS NOT NULL) OR ("subject" = 'PROCESS' AND "process" IS NOT NULL) OR ("subject" = 'MACHINE' AND "machine_id" IS NOT NULL)
);
ALTER TABLE "qc_inspection" ADD CONSTRAINT "qc_inspection_maker_checker_check" CHECK ("auth_by" IS NULL OR ("auth_by" <> "inspector_id" AND ("entered_by" IS NULL OR "auth_by" <> "entered_by")));
ALTER TABLE "qc_inspection_line" ADD CONSTRAINT "qc_inspection_line_result_check" CHECK ("result" IN ('PASS', 'FAIL') AND ("result" = 'PASS' OR "value" IS NOT NULL));
-- A scrap line may name the material it came from (3f-2): then with the quantity of that material scrapped.
ALTER TABLE "sto_issue_return_line" ADD CONSTRAINT "sto_issue_return_line_scrap_of_check" CHECK (
  ("scrap_of_item_id" IS NULL AND "scrap_of_qty" IS NULL) OR ("purpose" = 'SCRAP' AND "scrap_of_item_id" IS NOT NULL AND "scrap_of_qty" > 0)
);

-- admin-grant:begin
-- New keys sto.stock_report.*; qc.inspection.* is in the catalog since role_keys_and_catalog and is re-asserted here
-- for every company's admin role now that the screen is built (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sto.stock_report.view'), ('sto.stock_report.export'), ('sto.stock_report.print'),
  ('qc.inspection.view'), ('qc.inspection.create'), ('qc.inspection.edit'), ('qc.inspection.approve'), ('qc.inspection.cancel'), ('qc.inspection.export'), ('qc.inspection.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions), only roles never saved in Role Master:
-- Stores works the stock reports; Purchase, Production and Quality read them; Quality and Production enter daily
-- inspections. Approve and cancel are control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('stores', 'sto.stock_report.view'), ('stores', 'sto.stock_report.export'), ('stores', 'sto.stock_report.print'),
  ('purchase', 'sto.stock_report.view'), ('production', 'sto.stock_report.view'), ('quality', 'sto.stock_report.view'),
  ('quality', 'qc.inspection.view'), ('quality', 'qc.inspection.create'), ('quality', 'qc.inspection.edit'), ('quality', 'qc.inspection.export'), ('quality', 'qc.inspection.print'),
  ('production', 'qc.inspection.view'), ('production', 'qc.inspection.create'), ('production', 'qc.inspection.edit'), ('production', 'qc.inspection.export'), ('production', 'qc.inspection.print')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
