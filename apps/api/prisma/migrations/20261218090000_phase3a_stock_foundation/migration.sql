-- CreateTable
CREATE TABLE "sys_voucher_type" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "series_code" TEXT,
    "doc_type" TEXT,
    "stock_effect" TEXT NOT NULL,
    "is_standard" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sys_voucher_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_location_type" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_location_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_location" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "parent_id" UUID,
    "location_type_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_rejected" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_opening_stock" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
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

    CONSTRAINT "sto_opening_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_opening_stock_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "location_id" UUID,
    "stock_type" TEXT NOT NULL DEFAULT 'FRESH',
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_opening_stock_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_stock_ledger" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "txn_date" DATE NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_type" TEXT NOT NULL,
    "doc_id" UUID NOT NULL,
    "doc_line_id" UUID,
    "doc_no" TEXT,
    "item_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "location_id" UUID,
    "stock_type" TEXT NOT NULL,
    "qty_in" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_out" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reverses_id" UUID,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_stock_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sys_voucher_type_tenant_id_code_key" ON "sys_voucher_type"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "sto_location_type_tenant_id_code_key" ON "sto_location_type"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "sto_location_godown_id_idx" ON "sto_location"("godown_id");

-- CreateIndex
CREATE INDEX "sto_location_parent_id_idx" ON "sto_location"("parent_id");

-- CreateIndex
CREATE INDEX "sto_location_location_type_id_idx" ON "sto_location"("location_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_location_tenant_id_godown_id_code_key" ON "sto_location"("tenant_id", "godown_id", "code");

-- CreateIndex
CREATE INDEX "sto_opening_stock_tenant_id_branch_id_fy_code_status_idx" ON "sto_opening_stock"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sto_opening_stock_branch_id_idx" ON "sto_opening_stock"("branch_id");

-- CreateIndex
CREATE INDEX "sto_opening_stock_voucher_type_id_idx" ON "sto_opening_stock"("voucher_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_opening_stock_tenant_id_branch_id_doc_no_key" ON "sto_opening_stock"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sto_opening_stock_line_item_id_idx" ON "sto_opening_stock_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_opening_stock_line_godown_id_idx" ON "sto_opening_stock_line"("godown_id");

-- CreateIndex
CREATE INDEX "sto_opening_stock_line_location_id_idx" ON "sto_opening_stock_line"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_opening_stock_line_doc_id_seq_key" ON "sto_opening_stock_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_tenant_id_branch_id_item_id_txn_date_idx" ON "sto_stock_ledger"("tenant_id", "branch_id", "item_id", "txn_date");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_tenant_id_doc_type_doc_id_idx" ON "sto_stock_ledger"("tenant_id", "doc_type", "doc_id");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_branch_id_idx" ON "sto_stock_ledger"("branch_id");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_voucher_type_id_idx" ON "sto_stock_ledger"("voucher_type_id");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_item_id_idx" ON "sto_stock_ledger"("item_id");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_godown_id_idx" ON "sto_stock_ledger"("godown_id");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_location_id_idx" ON "sto_stock_ledger"("location_id");

-- CreateIndex
CREATE INDEX "sto_stock_ledger_reverses_id_idx" ON "sto_stock_ledger"("reverses_id");

-- AddForeignKey
ALTER TABLE "sto_location" ADD CONSTRAINT "sto_location_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_location" ADD CONSTRAINT "sto_location_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_location" ADD CONSTRAINT "sto_location_location_type_id_fkey" FOREIGN KEY ("location_type_id") REFERENCES "sto_location_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_opening_stock" ADD CONSTRAINT "sto_opening_stock_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_opening_stock" ADD CONSTRAINT "sto_opening_stock_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_opening_stock_line" ADD CONSTRAINT "sto_opening_stock_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sto_opening_stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_opening_stock_line" ADD CONSTRAINT "sto_opening_stock_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_opening_stock_line" ADD CONSTRAINT "sto_opening_stock_line_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_opening_stock_line" ADD CONSTRAINT "sto_opening_stock_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "sto_stock_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (values in packages/shared stock.ts)
ALTER TABLE "sys_voucher_type" ADD CONSTRAINT "sys_voucher_type_stock_effect_check" CHECK ("stock_effect" IN ('1', '0', '-1', 'ADJ'));
ALTER TABLE "sto_location" ADD CONSTRAINT "sto_location_parent_check" CHECK ("parent_id" IS NULL OR "parent_id" <> "id");
ALTER TABLE "sto_opening_stock" ADD CONSTRAINT "sto_opening_stock_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "sto_opening_stock" ADD CONSTRAINT "sto_opening_stock_issued_check" CHECK ("status" NOT IN ('AU') OR "doc_no" IS NOT NULL);
ALTER TABLE "sto_opening_stock" ADD CONSTRAINT "sto_opening_stock_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "sto_opening_stock_line" ADD CONSTRAINT "sto_opening_stock_line_qty_check" CHECK ("qty" > 0 AND "rate" >= 0 AND "value" >= 0);
ALTER TABLE "sto_opening_stock_line" ADD CONSTRAINT "sto_opening_stock_line_stock_type_check" CHECK ("stock_type" IN ('FRESH', 'QC_HOLD', 'REJECTED'));
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_qty_check" CHECK ("qty_in" >= 0 AND "qty_out" >= 0 AND (("qty_in" > 0) <> ("qty_out" > 0)) AND "rate" >= 0 AND "value" >= 0);
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_stock_type_check" CHECK ("stock_type" IN ('FRESH', 'QC_HOLD', 'REJECTED'));
ALTER TABLE "sto_stock_ledger" ADD CONSTRAINT "sto_stock_ledger_reverses_check" CHECK ("reverses_id" IS NULL OR "reverses_id" <> "id");
-- A posted row is reversed at most once.
CREATE UNIQUE INDEX "sto_stock_ledger_reverses_once_key" ON "sto_stock_ledger"("reverses_id") WHERE "reverses_id" IS NOT NULL;

-- The stock ledger is append-only (03 "Rules in the database"): a correction is a reversing row, never an update.
CREATE FUNCTION "sto_stock_ledger_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'sto_stock_ledger is append-only: post a reversing row instead' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER "sto_stock_ledger_no_update" BEFORE UPDATE OR DELETE ON "sto_stock_ledger" FOR EACH ROW EXECUTE FUNCTION "sto_stock_ledger_append_only"();
CREATE TRIGGER "sto_stock_ledger_no_truncate" BEFORE TRUNCATE ON "sto_stock_ledger" FOR EACH STATEMENT EXECUTE FUNCTION "sto_stock_ledger_append_only"();

-- Every company starts with the standard stock voucher types and location types (STANDARD_VOUCHER_TYPES and
-- STANDARD_LOCATION_TYPES in packages/shared stock.ts; new companies get them from provisionStandardData).
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", v."code", v."name", v."series_code", v."doc_type", v."stock_effect", true
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('GRN', 'Goods receipt note', 'GR', 'sto.grn', '1'),
  ('OS', 'Opening stock', 'OS', 'sto.opening_stock', '1'),
  ('IR', 'Issue return', 'IR', 'sto.issue', '1'),
  ('PR', 'Production return', 'PR', 'sto.issue', '1'),
  ('ISP', 'Issue for production', 'ISP', 'sto.issue', '-1'),
  ('RGP', 'Returnable gate pass', 'RGP', 'sto.gate_pass', '-1'),
  ('NGP', 'Non-returnable gate pass', 'NGP', 'sto.gate_pass', '-1'),
  ('DC', 'Dispatch challan', 'DC', 'dis.challan', '-1'),
  ('SI', 'Sales invoice (goods)', 'INV', 'dis.invoice', '-1'),
  ('SSI', 'Service invoice', 'SINV', 'dis.invoice', '0'),
  ('AD', 'Stock journal (adjustment)', 'AD', NULL, 'ADJ'),
  ('RJC', 'Repair job card', 'RJC', 'ser.repair_jobcard', '0')
) AS v("code", "name", "series_code", "doc_type", "stock_effect")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

INSERT INTO "sto_location_type" ("id", "tenant_id", "code", "name")
SELECT gen_random_uuid(), t."id", v."code", v."name"
FROM "sys_tenant" t CROSS JOIN (VALUES ('BIN', 'Bin'), ('RACK', 'Rack'), ('PALLET', 'Pallet'), ('OPEN', 'Open space')) AS v("code", "name")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sys.voucher_type.view'), ('sys.voucher_type.create'), ('sys.voucher_type.edit'), ('sys.voucher_type.export'), ('sys.voucher_type.print'),
  ('sto.location.view'), ('sto.location.create'), ('sto.location.edit'), ('sto.location.export'), ('sto.location.print'),
  ('sto.opening_stock.view'), ('sto.opening_stock.create'), ('sto.opening_stock.edit'), ('sto.opening_stock.approve'),
  ('sto.opening_stock.cancel'), ('sto.opening_stock.export'), ('sto.opening_stock.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Stores role starts as a new company's does (defaultRolePermissions): locations and opening stock to work
-- with (approve and cancel are control actions an admin grants in Role Master), voucher types to look at. Only seeded
-- roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sys.voucher_type.view'),
  ('sto.location.view'), ('sto.location.create'), ('sto.location.edit'), ('sto.location.export'), ('sto.location.print'),
  ('sto.opening_stock.view'), ('sto.opening_stock.create'), ('sto.opening_stock.edit'), ('sto.opening_stock.export'), ('sto.opening_stock.print')
) AS k("permission")
WHERE r."key" = 'stores' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;

-- Lookups (View only), as a new company's seeded roles have them: voucher types for Purchase and Billing, locations for
-- Purchase, Quality and Production.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('purchase', 'sys.voucher_type.view'), ('billing', 'sys.voucher_type.view'),
  ('purchase', 'sto.location.view'), ('quality', 'sto.location.view'), ('production', 'sto.location.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
