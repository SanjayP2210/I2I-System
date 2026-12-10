-- AlterTable
ALTER TABLE "mst_item" ADD COLUMN     "item_group" TEXT,
ADD COLUMN     "item_type" TEXT,
ADD COLUMN     "source" TEXT;

-- AlterTable
ALTER TABLE "ord_order" ADD COLUMN     "design_end" DATE,
ADD COLUMN     "design_start" DATE,
ADD COLUMN     "production_end" DATE,
ADD COLUMN     "production_start" DATE,
ADD COLUMN     "purchase_end" DATE,
ADD COLUMN     "purchase_start" DATE;

-- CreateTable
CREATE TABLE "prd_bom" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "remarks" TEXT,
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

    CONSTRAINT "prd_bom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_bom_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "bom_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "uom_id" UUID NOT NULL,
    "scrap_pct" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_bom_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_order_bom" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_order_bom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_order_bom_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_bom_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "product_item_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "uom_id" UUID NOT NULL,
    "scrap_pct" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "origin" TEXT NOT NULL DEFAULT 'ADDED',
    "changed" BOOLEAN NOT NULL DEFAULT false,
    "master_bom_id" UUID,
    "master_revision" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_order_bom_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_order" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "prod_type" TEXT NOT NULL DEFAULT 'SO',
    "order_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "completed_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "planned_start" DATE,
    "planned_end" DATE,
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_order_progress" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "prod_order_id" UUID NOT NULL,
    "entry_date" DATE NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "prd_order_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prd_bom_tenant_id_status_idx" ON "prd_bom"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "prd_bom_item_id_idx" ON "prd_bom"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_bom_tenant_id_item_id_key" ON "prd_bom"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "prd_bom_line_item_id_idx" ON "prd_bom_line"("item_id");

-- CreateIndex
CREATE INDEX "prd_bom_line_uom_id_idx" ON "prd_bom_line"("uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_bom_line_bom_id_seq_key" ON "prd_bom_line"("bom_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "prd_order_bom_order_id_key" ON "prd_order_bom"("order_id");

-- CreateIndex
CREATE INDEX "prd_order_bom_tenant_id_idx" ON "prd_order_bom"("tenant_id");

-- CreateIndex
CREATE INDEX "prd_order_bom_line_product_item_id_idx" ON "prd_order_bom_line"("product_item_id");

-- CreateIndex
CREATE INDEX "prd_order_bom_line_item_id_idx" ON "prd_order_bom_line"("item_id");

-- CreateIndex
CREATE INDEX "prd_order_bom_line_uom_id_idx" ON "prd_order_bom_line"("uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_order_bom_line_order_bom_id_seq_key" ON "prd_order_bom_line"("order_bom_id", "seq");

-- CreateIndex
CREATE INDEX "prd_order_tenant_id_branch_id_fy_code_status_idx" ON "prd_order"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "prd_order_branch_id_idx" ON "prd_order"("branch_id");

-- CreateIndex
CREATE INDEX "prd_order_order_id_idx" ON "prd_order"("order_id");

-- CreateIndex
CREATE INDEX "prd_order_item_id_idx" ON "prd_order"("item_id");

-- CreateIndex
CREATE INDEX "prd_order_uom_id_idx" ON "prd_order"("uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_order_tenant_id_branch_id_doc_no_key" ON "prd_order"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "prd_order_progress_prod_order_id_idx" ON "prd_order_progress"("prod_order_id");

-- CreateIndex
CREATE INDEX "prd_order_progress_tenant_id_idx" ON "prd_order_progress"("tenant_id");

-- AddForeignKey
ALTER TABLE "prd_bom" ADD CONSTRAINT "prd_bom_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_bom_line" ADD CONSTRAINT "prd_bom_line_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "prd_bom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_bom_line" ADD CONSTRAINT "prd_bom_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_bom_line" ADD CONSTRAINT "prd_bom_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order_bom" ADD CONSTRAINT "prd_order_bom_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order_bom_line" ADD CONSTRAINT "prd_order_bom_line_order_bom_id_fkey" FOREIGN KEY ("order_bom_id") REFERENCES "prd_order_bom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order_bom_line" ADD CONSTRAINT "prd_order_bom_line_product_item_id_fkey" FOREIGN KEY ("product_item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order_bom_line" ADD CONSTRAINT "prd_order_bom_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order_bom_line" ADD CONSTRAINT "prd_order_bom_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order" ADD CONSTRAINT "prd_order_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order" ADD CONSTRAINT "prd_order_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order" ADD CONSTRAINT "prd_order_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order" ADD CONSTRAINT "prd_order_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_order_progress" ADD CONSTRAINT "prd_order_progress_prod_order_id_fkey" FOREIGN KEY ("prod_order_id") REFERENCES "prd_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules the database refuses on its own (06 common statuses; 12 Stores reference item sources).
ALTER TABLE "mst_item" ADD CONSTRAINT "mst_item_source_check" CHECK ("source" IS NULL OR "source" IN ('MFG_INHOUSE', 'MFG_OUTSOURCE', 'BOUGHT_OUT'));
ALTER TABLE "prd_bom" ADD CONSTRAINT "prd_bom_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ'));
ALTER TABLE "prd_bom" ADD CONSTRAINT "prd_bom_revision_check" CHECK ("revision" >= 0);
ALTER TABLE "prd_bom_line" ADD CONSTRAINT "prd_bom_line_qty_check" CHECK ("qty" > 0 AND "scrap_pct" >= 0 AND "scrap_pct" < 100);
ALTER TABLE "prd_order_bom_line" ADD CONSTRAINT "prd_order_bom_line_qty_check" CHECK ("qty" > 0 AND "scrap_pct" >= 0 AND "scrap_pct" < 100);
ALTER TABLE "prd_order_bom_line" ADD CONSTRAINT "prd_order_bom_line_origin_check" CHECK ("origin" IN ('MASTER', 'ADDED'));
ALTER TABLE "prd_order" ADD CONSTRAINT "prd_order_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CL', 'CN'));
ALTER TABLE "prd_order" ADD CONSTRAINT "prd_order_type_check" CHECK ("prod_type" IN ('SO'));
ALTER TABLE "prd_order" ADD CONSTRAINT "prd_order_qty_check" CHECK ("qty" > 0 AND "completed_qty" >= 0 AND "completed_qty" <= "qty");
ALTER TABLE "prd_order_progress" ADD CONSTRAINT "prd_order_progress_qty_check" CHECK ("qty" > 0);
ALTER TABLE "ord_order" ADD CONSTRAINT "ord_order_plan_dates_check" CHECK (
  ("design_end" IS NULL OR "design_start" IS NULL OR "design_end" >= "design_start") AND
  ("purchase_end" IS NULL OR "purchase_start" IS NULL OR "purchase_end" >= "purchase_start") AND
  ("production_end" IS NULL OR "production_start" IS NULL OR "production_end" >= "production_start"));

-- Production orders run per branch like orders, so new production order series carry the branch code {B}. Series
-- already used keep their pattern (gap-free); an unused one moves to the new default.
UPDATE "sys_number_series" SET "pattern" = '{T}/{B}/PROD/{N:5}/{FY}' WHERE "doc_type" = 'PROD' AND "next_no" = "start_no" AND "pattern" = '{T}/PROD/{N:5}/{FY}';

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('prd.order_bom.view'), ('prd.order_bom.edit'), ('prd.order_bom.export'), ('prd.order_bom.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Design role starts with the order BOM screen, as a new company's does (defaultRolePermissions).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('prd.order_bom.view'), ('prd.order_bom.edit'), ('prd.order_bom.export'), ('prd.order_bom.print')) AS k("permission")
WHERE r."key" = 'design'
ON CONFLICT ("role_id", "permission") DO NOTHING;
