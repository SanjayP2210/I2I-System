-- CreateTable
CREATE TABLE "mst_item_stock_level" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "max_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "batch_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_item_stock_level_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pur_indent" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "department" TEXT NOT NULL,
    "order_id" UUID,
    "prod_order_id" UUID,
    "requisition_id" UUID,
    "machine_details" TEXT,
    "manual_reason" TEXT,
    "remarks" TEXT,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "revisions" JSONB NOT NULL DEFAULT '[]',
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

    CONSTRAINT "pur_indent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pur_indent_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "required_date" DATE,
    "qty" DECIMAL(18,4) NOT NULL,
    "po_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "stock_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "max_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL,
    "new_part" BOOLEAN NOT NULL DEFAULT false,
    "requisition_line_id" UUID,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "pur_indent_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_requisition" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "required_date" DATE,
    "godown_id" UUID,
    "department" TEXT,
    "order_id" UUID,
    "prod_order_id" UUID,
    "job_card_no" TEXT,
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "entered_by" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_requisition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_requisition_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "stock_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "issued_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "required_date" DATE,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_requisition_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_issue" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "requisition_id" UUID,
    "godown_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "remarks" TEXT,
    "entered_by" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_issue_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "requested_qty" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "requisition_line_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_issue_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mst_item_stock_level_item_id_idx" ON "mst_item_stock_level"("item_id");

-- CreateIndex
CREATE INDEX "mst_item_stock_level_godown_id_idx" ON "mst_item_stock_level"("godown_id");

-- CreateIndex
CREATE UNIQUE INDEX "mst_item_stock_level_tenant_id_item_id_godown_id_key" ON "mst_item_stock_level"("tenant_id", "item_id", "godown_id");

-- CreateIndex
CREATE INDEX "pur_indent_tenant_id_branch_id_fy_code_status_idx" ON "pur_indent"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "pur_indent_branch_id_idx" ON "pur_indent"("branch_id");

-- CreateIndex
CREATE INDEX "pur_indent_order_id_idx" ON "pur_indent"("order_id");

-- CreateIndex
CREATE INDEX "pur_indent_prod_order_id_idx" ON "pur_indent"("prod_order_id");

-- CreateIndex
CREATE INDEX "pur_indent_requisition_id_idx" ON "pur_indent"("requisition_id");

-- CreateIndex
CREATE UNIQUE INDEX "pur_indent_tenant_id_branch_id_doc_no_key" ON "pur_indent"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "pur_indent_line_tenant_id_item_id_idx" ON "pur_indent_line"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "pur_indent_line_item_id_idx" ON "pur_indent_line"("item_id");

-- CreateIndex
CREATE INDEX "pur_indent_line_uom_id_idx" ON "pur_indent_line"("uom_id");

-- CreateIndex
CREATE INDEX "pur_indent_line_requisition_line_id_idx" ON "pur_indent_line"("requisition_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "pur_indent_line_doc_id_seq_key" ON "pur_indent_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sto_requisition_tenant_id_branch_id_fy_code_status_idx" ON "sto_requisition"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sto_requisition_branch_id_idx" ON "sto_requisition"("branch_id");

-- CreateIndex
CREATE INDEX "sto_requisition_godown_id_idx" ON "sto_requisition"("godown_id");

-- CreateIndex
CREATE INDEX "sto_requisition_order_id_idx" ON "sto_requisition"("order_id");

-- CreateIndex
CREATE INDEX "sto_requisition_prod_order_id_idx" ON "sto_requisition"("prod_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_requisition_tenant_id_branch_id_doc_no_key" ON "sto_requisition"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sto_requisition_line_item_id_idx" ON "sto_requisition_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_requisition_line_uom_id_idx" ON "sto_requisition_line"("uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_requisition_line_doc_id_seq_key" ON "sto_requisition_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sto_issue_tenant_id_branch_id_fy_code_status_idx" ON "sto_issue"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sto_issue_branch_id_idx" ON "sto_issue"("branch_id");

-- CreateIndex
CREATE INDEX "sto_issue_requisition_id_idx" ON "sto_issue"("requisition_id");

-- CreateIndex
CREATE INDEX "sto_issue_godown_id_idx" ON "sto_issue"("godown_id");

-- CreateIndex
CREATE INDEX "sto_issue_line_item_id_idx" ON "sto_issue_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_issue_line_uom_id_idx" ON "sto_issue_line"("uom_id");

-- CreateIndex
CREATE INDEX "sto_issue_line_requisition_line_id_idx" ON "sto_issue_line"("requisition_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_issue_line_doc_id_seq_key" ON "sto_issue_line"("doc_id", "seq");

-- AddForeignKey
ALTER TABLE "mst_item_stock_level" ADD CONSTRAINT "mst_item_stock_level_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_item_stock_level" ADD CONSTRAINT "mst_item_stock_level_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent" ADD CONSTRAINT "pur_indent_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent" ADD CONSTRAINT "pur_indent_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent" ADD CONSTRAINT "pur_indent_prod_order_id_fkey" FOREIGN KEY ("prod_order_id") REFERENCES "prd_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent" ADD CONSTRAINT "pur_indent_requisition_id_fkey" FOREIGN KEY ("requisition_id") REFERENCES "sto_requisition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent_line" ADD CONSTRAINT "pur_indent_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "pur_indent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent_line" ADD CONSTRAINT "pur_indent_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent_line" ADD CONSTRAINT "pur_indent_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pur_indent_line" ADD CONSTRAINT "pur_indent_line_requisition_line_id_fkey" FOREIGN KEY ("requisition_line_id") REFERENCES "sto_requisition_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_requisition" ADD CONSTRAINT "sto_requisition_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_requisition" ADD CONSTRAINT "sto_requisition_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_requisition" ADD CONSTRAINT "sto_requisition_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_requisition" ADD CONSTRAINT "sto_requisition_prod_order_id_fkey" FOREIGN KEY ("prod_order_id") REFERENCES "prd_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_requisition_line" ADD CONSTRAINT "sto_requisition_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sto_requisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_requisition_line" ADD CONSTRAINT "sto_requisition_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_requisition_line" ADD CONSTRAINT "sto_requisition_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_requisition_id_fkey" FOREIGN KEY ("requisition_id") REFERENCES "sto_requisition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sto_issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_requisition_line_id_fkey" FOREIGN KEY ("requisition_line_id") REFERENCES "sto_requisition_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Checks (values in packages/shared purchase.ts)
ALTER TABLE "mst_item_stock_level" ADD CONSTRAINT "mst_item_stock_level_qty_check" CHECK ("min_qty" >= 0 AND "max_qty" >= 0 AND "batch_qty" >= 0 AND ("max_qty" = 0 OR "max_qty" >= "min_qty"));
ALTER TABLE "pur_indent" ADD CONSTRAINT "pur_indent_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN', 'CL'));
ALTER TABLE "pur_indent" ADD CONSTRAINT "pur_indent_department_check" CHECK ("department" IN ('PURCHASE', 'PRODUCTION', 'STORES'));
ALTER TABLE "pur_indent" ADD CONSTRAINT "pur_indent_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "pur_indent_line" ADD CONSTRAINT "pur_indent_line_qty_check" CHECK ("qty" > 0 AND "po_qty" >= 0 AND "po_qty" <= "qty" AND "rate" >= 0);
ALTER TABLE "pur_indent_line" ADD CONSTRAINT "pur_indent_line_source_check" CHECK ("source" IN ('SHORTAGE', 'MIN_STOCK', 'MANUAL'));
ALTER TABLE "sto_requisition" ADD CONSTRAINT "sto_requisition_status_check" CHECK ("status" IN ('DR', 'OP', 'CL', 'CN'));
ALTER TABLE "sto_requisition_line" ADD CONSTRAINT "sto_requisition_line_qty_check" CHECK ("qty" > 0 AND "issued_qty" >= 0);
ALTER TABLE "sto_issue" ADD CONSTRAINT "sto_issue_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "sto_issue_line" ADD CONSTRAINT "sto_issue_line_qty_check" CHECK ("qty" >= 0 AND "requested_qty" > 0);

-- Indents now run per branch with the branch code ({T}/{B}/IND/nnnnn/{FY}); a series not used yet takes the new pattern.
UPDATE "sys_number_series" SET "pattern" = '{T}/{B}/IND/{N:5}/{FY}' WHERE "doc_type" = 'IND' AND "next_no" = "start_no" AND "pattern" = '{T}/IND/{N:5}/{FY}';

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('pur.stock_level.view'), ('pur.stock_level.create'), ('pur.stock_level.edit'), ('pur.stock_level.export'), ('pur.stock_level.print'),
  ('sto.requisition.view'), ('sto.requisition.create'), ('sto.requisition.edit'), ('sto.requisition.cancel'), ('sto.requisition.export'), ('sto.requisition.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions), only roles never saved in Role Master:
-- Purchase works on shortage, indents and stock levels and sees requisitions, production orders and order BOMs;
-- Production raises indents and requisitions and sees the shortage list; Stores works on requisitions and stock levels.
-- Approve and cancel of indents are control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('purchase', 'pur.shortage.view'), ('purchase', 'pur.shortage.export'), ('purchase', 'pur.shortage.print'),
  ('purchase', 'pur.indent.view'), ('purchase', 'pur.indent.create'), ('purchase', 'pur.indent.edit'), ('purchase', 'pur.indent.export'), ('purchase', 'pur.indent.print'),
  ('purchase', 'pur.stock_level.view'), ('purchase', 'pur.stock_level.create'), ('purchase', 'pur.stock_level.edit'), ('purchase', 'pur.stock_level.export'), ('purchase', 'pur.stock_level.print'),
  ('purchase', 'sto.requisition.view'), ('purchase', 'prd.order.view'), ('purchase', 'prd.order_bom.view'),
  ('production', 'pur.indent.view'), ('production', 'pur.indent.create'), ('production', 'pur.indent.edit'), ('production', 'pur.indent.export'), ('production', 'pur.indent.print'),
  ('production', 'sto.requisition.view'), ('production', 'sto.requisition.create'), ('production', 'sto.requisition.edit'), ('production', 'sto.requisition.export'), ('production', 'sto.requisition.print'),
  ('production', 'pur.shortage.view'), ('production', 'pur.stock_level.view'), ('production', 'prd.order_bom.view'),
  ('stores', 'sto.requisition.view'), ('stores', 'sto.requisition.create'), ('stores', 'sto.requisition.edit'), ('stores', 'sto.requisition.export'), ('stores', 'sto.requisition.print'),
  ('stores', 'pur.stock_level.view'), ('stores', 'pur.stock_level.create'), ('stores', 'pur.stock_level.edit'), ('stores', 'pur.stock_level.export'), ('stores', 'pur.stock_level.print'),
  ('stores', 'pur.shortage.view'), ('stores', 'prd.order.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
