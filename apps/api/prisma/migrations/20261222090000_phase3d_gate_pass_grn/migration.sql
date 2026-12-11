-- CreateTable
CREATE TABLE "sto_gate_pass" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "party_address" TEXT,
    "godown_id" UUID NOT NULL,
    "purpose" TEXT,
    "expected_return_date" DATE,
    "vehicle_no" TEXT,
    "remarks" TEXT,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "sto_gate_pass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_gate_pass_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "hsn_id" UUID,
    "location_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "returned_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_gate_pass_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_grn" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_address" TEXT,
    "currency_id" UUID,
    "currency_rate" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "ref_no" TEXT,
    "ref_date" DATE,
    "transporter" TEXT,
    "gate_entry_no" TEXT,
    "vehicle_no" TEXT,
    "driver_name" TEXT,
    "lr_no" TEXT,
    "lr_date" DATE,
    "godown_id" UUID NOT NULL,
    "department" TEXT,
    "challan_no" TEXT,
    "po_id" UUID,
    "no_po_reason" TEXT,
    "remarks" TEXT,
    "total_received" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_rejected" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "sto_grn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sto_grn_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "location_id" UUID,
    "stock_type" TEXT NOT NULL DEFAULT 'QC_HOLD',
    "pkg_nos" TEXT,
    "pkg_qty" DECIMAL(18,4),
    "received_qty" DECIMAL(18,4) NOT NULL,
    "rejected_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty" DECIMAL(18,4) NOT NULL,
    "pending_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "po_line_id" UUID,
    "gate_pass_line_id" UUID,
    "qc_accepted_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qc_rejected_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "billed_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sto_grn_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sto_gate_pass_tenant_id_branch_id_fy_code_status_idx" ON "sto_gate_pass"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sto_gate_pass_branch_id_idx" ON "sto_gate_pass"("branch_id");

-- CreateIndex
CREATE INDEX "sto_gate_pass_voucher_type_id_idx" ON "sto_gate_pass"("voucher_type_id");

-- CreateIndex
CREATE INDEX "sto_gate_pass_party_id_idx" ON "sto_gate_pass"("party_id");

-- CreateIndex
CREATE INDEX "sto_gate_pass_godown_id_idx" ON "sto_gate_pass"("godown_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_gate_pass_tenant_id_branch_id_doc_no_key" ON "sto_gate_pass"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sto_gate_pass_line_tenant_id_item_id_idx" ON "sto_gate_pass_line"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "sto_gate_pass_line_item_id_idx" ON "sto_gate_pass_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_gate_pass_line_uom_id_idx" ON "sto_gate_pass_line"("uom_id");

-- CreateIndex
CREATE INDEX "sto_gate_pass_line_hsn_id_idx" ON "sto_gate_pass_line"("hsn_id");

-- CreateIndex
CREATE INDEX "sto_gate_pass_line_location_id_idx" ON "sto_gate_pass_line"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_gate_pass_line_doc_id_seq_key" ON "sto_gate_pass_line"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "sto_grn_tenant_id_branch_id_fy_code_status_idx" ON "sto_grn"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "sto_grn_branch_id_idx" ON "sto_grn"("branch_id");

-- CreateIndex
CREATE INDEX "sto_grn_voucher_type_id_idx" ON "sto_grn"("voucher_type_id");

-- CreateIndex
CREATE INDEX "sto_grn_vendor_id_idx" ON "sto_grn"("vendor_id");

-- CreateIndex
CREATE INDEX "sto_grn_currency_id_idx" ON "sto_grn"("currency_id");

-- CreateIndex
CREATE INDEX "sto_grn_godown_id_idx" ON "sto_grn"("godown_id");

-- CreateIndex
CREATE INDEX "sto_grn_po_id_idx" ON "sto_grn"("po_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_grn_tenant_id_branch_id_doc_no_key" ON "sto_grn"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sto_grn_line_tenant_id_item_id_idx" ON "sto_grn_line"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "sto_grn_line_item_id_idx" ON "sto_grn_line"("item_id");

-- CreateIndex
CREATE INDEX "sto_grn_line_uom_id_idx" ON "sto_grn_line"("uom_id");

-- CreateIndex
CREATE INDEX "sto_grn_line_location_id_idx" ON "sto_grn_line"("location_id");

-- CreateIndex
CREATE INDEX "sto_grn_line_po_line_id_idx" ON "sto_grn_line"("po_line_id");

-- CreateIndex
CREATE INDEX "sto_grn_line_gate_pass_line_id_idx" ON "sto_grn_line"("gate_pass_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "sto_grn_line_doc_id_seq_key" ON "sto_grn_line"("doc_id", "seq");

-- AddForeignKey
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass_line" ADD CONSTRAINT "sto_gate_pass_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sto_gate_pass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass_line" ADD CONSTRAINT "sto_gate_pass_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass_line" ADD CONSTRAINT "sto_gate_pass_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass_line" ADD CONSTRAINT "sto_gate_pass_line_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_gate_pass_line" ADD CONSTRAINT "sto_gate_pass_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "mst_currency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "pur_po"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sto_grn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "pur_po_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_gate_pass_line_id_fkey" FOREIGN KEY ("gate_pass_line_id") REFERENCES "sto_gate_pass_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks (values in packages/shared grn.ts)
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_kind_check" CHECK ("kind" IN ('RGP', 'NGP'));
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN', 'CL'));
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_return_date_check" CHECK (("kind" = 'RGP' AND "expected_return_date" IS NOT NULL AND "expected_return_date" >= "doc_date") OR ("kind" = 'NGP' AND "expected_return_date" IS NULL));
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "sto_gate_pass_line" ADD CONSTRAINT "sto_gate_pass_line_qty_check" CHECK ("qty" > 0 AND "returned_qty" >= 0 AND "returned_qty" <= "qty" AND "rate" >= 0);
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_currency_rate_check" CHECK ("currency_rate" > 0);
ALTER TABLE "sto_grn" ADD CONSTRAINT "sto_grn_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
-- Received goods always come in on QC hold (06 "Confirmed business rules" 1): never usable until QC accepts them.
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_stock_type_check" CHECK ("stock_type" = 'QC_HOLD');
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_qty_check" CHECK (
  "received_qty" > 0 AND "rejected_qty" >= 0 AND "rejected_qty" <= "received_qty" AND "qty" = "received_qty" - "rejected_qty"
  AND "rate" >= 0 AND "pending_qty" >= 0 AND "qc_accepted_qty" >= 0 AND "qc_rejected_qty" >= 0 AND "qc_accepted_qty" + "qc_rejected_qty" <= "qty" AND "billed_qty" >= 0
);
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_reference_check" CHECK ("po_line_id" IS NULL OR "gate_pass_line_id" IS NULL);

-- Every company gets the other two GRN voucher types (STANDARD_VOUCHER_TYPES in packages/shared stock.ts); they share
-- the GRN number series. New companies get them from provisionStandardData.
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", v."code", v."name", v."series_code", v."doc_type", v."stock_effect", true
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('REP', 'Repairing material inward', 'GR', 'sto.grn', '1'),
  ('GRG', 'Return gate pass (goods back)', 'GR', 'sto.grn', '1')
) AS v("code", "name", "series_code", "doc_type", "stock_effect")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- GRNs now run per branch with the branch code ({T}/{B}/GR/{FY}/nnnnn); a series not used yet takes the new pattern.
UPDATE "sys_number_series" SET "pattern" = '{T}/{B}/GR/{FY}/{N:5}' WHERE "doc_type" = 'GR' AND "next_no" = "start_no" AND "pattern" = '{T}/GR/{FY}/{N:5}';

-- admin-grant:begin
-- No new permission keys: sto.gate_pass.* and sto.grn.* are in the catalog since role_keys_and_catalog. Re-asserted
-- here for every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sto.gate_pass.view'), ('sto.gate_pass.create'), ('sto.gate_pass.edit'), ('sto.gate_pass.approve'), ('sto.gate_pass.cancel'), ('sto.gate_pass.export'), ('sto.gate_pass.print'),
  ('sto.grn.view'), ('sto.grn.create'), ('sto.grn.edit'), ('sto.grn.approve'), ('sto.grn.cancel'), ('sto.grn.export'), ('sto.grn.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions), only roles never saved in Role Master:
-- Stores works on gate passes and GRNs and picks the vendor or party, the currency and the PO it receives against;
-- Quality sees GRNs (GRNs waiting for QC). Approve and cancel are control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('stores', 'sto.gate_pass.view'), ('stores', 'sto.gate_pass.create'), ('stores', 'sto.gate_pass.edit'), ('stores', 'sto.gate_pass.export'), ('stores', 'sto.gate_pass.print'),
  ('stores', 'sto.grn.view'), ('stores', 'sto.grn.create'), ('stores', 'sto.grn.edit'), ('stores', 'sto.grn.export'), ('stores', 'sto.grn.print'),
  ('stores', 'mst.party.view'), ('stores', 'mst.currency.view'), ('stores', 'pur.po.view'),
  ('quality', 'sto.grn.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
