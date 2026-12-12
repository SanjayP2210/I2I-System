-- AlterTable
ALTER TABLE "pur_po_line" ADD COLUMN     "reopened_qty" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sto_gate_pass" ADD COLUMN     "rejection_memo_id" UUID;

-- CreateTable
CREATE TABLE "qc_rejection_reason" (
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

    CONSTRAINT "qc_rejection_reason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qc_inward" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "grn_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "rejected_location_id" UUID,
    "ref_no" TEXT,
    "ref_date" DATE,
    "remarks" TEXT,
    "total_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_accepted" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_rejected" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "qc_by" UUID,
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

    CONSTRAINT "qc_inward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qc_inward_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "grn_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "stock_type" TEXT NOT NULL DEFAULT 'QC_HOLD',
    "grn_qty" DECIMAL(18,4) NOT NULL,
    "inspected_qty" DECIMAL(18,4) NOT NULL,
    "accepted_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rejected_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rejection_reason_id" UUID,
    "location_id" UUID,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "qc_inward_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qc_rejection_memo" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "qc_inward_id" UUID NOT NULL,
    "qc_inward_line_id" UUID NOT NULL,
    "grn_line_id" UUID NOT NULL,
    "po_line_id" UUID,
    "vendor_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "location_id" UUID,
    "qty" DECIMAL(18,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "rejection_reason_id" UUID NOT NULL,
    "remarks" TEXT,
    "returned_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "reopened_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "reopen_reason" TEXT,
    "reopened_by" UUID,
    "reopened_at" TIMESTAMP(3),
    "debit_note_id" UUID,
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

    CONSTRAINT "qc_rejection_memo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "qc_rejection_reason_tenant_id_code_key" ON "qc_rejection_reason"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "qc_inward_tenant_id_branch_id_fy_code_status_idx" ON "qc_inward"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "qc_inward_branch_id_idx" ON "qc_inward"("branch_id");

-- CreateIndex
CREATE INDEX "qc_inward_voucher_type_id_idx" ON "qc_inward"("voucher_type_id");

-- CreateIndex
CREATE INDEX "qc_inward_grn_id_idx" ON "qc_inward"("grn_id");

-- CreateIndex
CREATE INDEX "qc_inward_vendor_id_idx" ON "qc_inward"("vendor_id");

-- CreateIndex
CREATE INDEX "qc_inward_godown_id_idx" ON "qc_inward"("godown_id");

-- CreateIndex
CREATE INDEX "qc_inward_rejected_location_id_idx" ON "qc_inward"("rejected_location_id");

-- CreateIndex
CREATE UNIQUE INDEX "qc_inward_tenant_id_branch_id_doc_no_key" ON "qc_inward"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "qc_inward_line_tenant_id_item_id_idx" ON "qc_inward_line"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "qc_inward_line_grn_line_id_idx" ON "qc_inward_line"("grn_line_id");

-- CreateIndex
CREATE INDEX "qc_inward_line_item_id_idx" ON "qc_inward_line"("item_id");

-- CreateIndex
CREATE INDEX "qc_inward_line_uom_id_idx" ON "qc_inward_line"("uom_id");

-- CreateIndex
CREATE INDEX "qc_inward_line_rejection_reason_id_idx" ON "qc_inward_line"("rejection_reason_id");

-- CreateIndex
CREATE INDEX "qc_inward_line_location_id_idx" ON "qc_inward_line"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "qc_inward_line_doc_id_seq_key" ON "qc_inward_line"("doc_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "qc_rejection_memo_qc_inward_line_id_key" ON "qc_rejection_memo"("qc_inward_line_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_tenant_id_branch_id_fy_code_status_idx" ON "qc_rejection_memo"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_tenant_id_vendor_id_item_id_idx" ON "qc_rejection_memo"("tenant_id", "vendor_id", "item_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_branch_id_idx" ON "qc_rejection_memo"("branch_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_qc_inward_id_idx" ON "qc_rejection_memo"("qc_inward_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_grn_line_id_idx" ON "qc_rejection_memo"("grn_line_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_po_line_id_idx" ON "qc_rejection_memo"("po_line_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_vendor_id_idx" ON "qc_rejection_memo"("vendor_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_item_id_idx" ON "qc_rejection_memo"("item_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_godown_id_idx" ON "qc_rejection_memo"("godown_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_location_id_idx" ON "qc_rejection_memo"("location_id");

-- CreateIndex
CREATE INDEX "qc_rejection_memo_rejection_reason_id_idx" ON "qc_rejection_memo"("rejection_reason_id");

-- CreateIndex
CREATE UNIQUE INDEX "qc_rejection_memo_tenant_id_branch_id_doc_no_key" ON "qc_rejection_memo"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sto_gate_pass_rejection_memo_id_idx" ON "sto_gate_pass"("rejection_memo_id");

-- AddForeignKey
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_rejection_memo_id_fkey" FOREIGN KEY ("rejection_memo_id") REFERENCES "qc_rejection_memo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_grn_id_fkey" FOREIGN KEY ("grn_id") REFERENCES "sto_grn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_rejected_location_id_fkey" FOREIGN KEY ("rejected_location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "qc_inward"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_grn_line_id_fkey" FOREIGN KEY ("grn_line_id") REFERENCES "sto_grn_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_rejection_reason_id_fkey" FOREIGN KEY ("rejection_reason_id") REFERENCES "qc_rejection_reason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_qc_inward_id_fkey" FOREIGN KEY ("qc_inward_id") REFERENCES "qc_inward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_qc_inward_line_id_fkey" FOREIGN KEY ("qc_inward_line_id") REFERENCES "qc_inward_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_grn_line_id_fkey" FOREIGN KEY ("grn_line_id") REFERENCES "sto_grn_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "pur_po_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "mst_godown"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "sto_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_rejection_reason_id_fkey" FOREIGN KEY ("rejection_reason_id") REFERENCES "qc_rejection_reason"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks (values in packages/shared quality.ts)
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
-- Maker-checker: QC By (the inspector) and Auth By are different users.
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_maker_checker_check" CHECK ("auth_by" IS NULL OR (("qc_by" IS NULL OR "auth_by" <> "qc_by") AND ("entered_by" IS NULL OR "auth_by" <> "entered_by")));
ALTER TABLE "qc_inward" ADD CONSTRAINT "qc_inward_totals_check" CHECK ("total_qty" = "total_accepted" + "total_rejected" AND "total_accepted" >= 0 AND "total_rejected" >= 0);
-- Accepted plus rejected is the quantity inspected; a rejection carries a reason; inspected goods come from QC hold.
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_qty_check" CHECK (
  "accepted_qty" >= 0 AND "rejected_qty" >= 0 AND "inspected_qty" > 0 AND "inspected_qty" = "accepted_qty" + "rejected_qty"
  AND "inspected_qty" <= "grn_qty" AND "rate" >= 0 AND ("rejected_qty" = 0 OR "rejection_reason_id" IS NOT NULL)
);
ALTER TABLE "qc_inward_line" ADD CONSTRAINT "qc_inward_line_stock_type_check" CHECK ("stock_type" = 'QC_HOLD');
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN', 'CL'));
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "qc_rejection_memo" ADD CONSTRAINT "qc_rejection_memo_qty_check" CHECK (
  "qty" > 0 AND "rate" >= 0 AND "returned_qty" >= 0 AND "returned_qty" <= "qty" AND "reopened_qty" >= 0 AND "reopened_qty" <= "qty"
  AND ("reopened_qty" = 0 OR ("po_line_id" IS NOT NULL AND "reopen_reason" IS NOT NULL AND "reopened_by" IS NOT NULL))
);
ALTER TABLE "pur_po_line" ADD CONSTRAINT "pur_po_line_reopened_qty_check" CHECK ("reopened_qty" >= 0);
-- A return gate pass of rejected goods is non-returnable.
ALTER TABLE "sto_gate_pass" ADD CONSTRAINT "sto_gate_pass_rejection_memo_check" CHECK ("rejection_memo_id" IS NULL OR "kind" = 'NGP');

-- Every company gets the two new voucher types (STANDARD_VOUCHER_TYPES in packages/shared stock.ts) and the standard
-- rejection reasons (STANDARD_REJECTION_REASONS in quality.ts). New companies get them from provisionStandardData.
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", v."code", v."name", v."series_code", v."doc_type", v."stock_effect", true
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('RTV', 'Return gate pass (rejected goods to vendor)', 'NGP', 'sto.gate_pass', '-1'),
  ('QC', 'QC inward (goods acceptance memo)', 'QC', 'qc.inward', 'ADJ')
) AS v("code", "name", "series_code", "doc_type", "stock_effect")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

INSERT INTO "qc_rejection_reason" ("id", "tenant_id", "code", "name", "updated_at")
SELECT gen_random_uuid(), t."id", r."code", r."name", CURRENT_TIMESTAMP
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('DIM', 'Dimension out of tolerance'), ('DMG', 'Damaged in transit'), ('MAT', 'Wrong material or grade'),
  ('FIN', 'Poor surface finish'), ('DOC', 'Test certificate missing')
) AS r("code", "name")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- GAMs now run per branch with the branch code ({T}/{B}/QC/nnnnn/{FY}); a series not used yet takes the new pattern.
UPDATE "sys_number_series" SET "pattern" = '{T}/{B}/QC/{N:5}/{FY}' WHERE "doc_type" = 'QC' AND "next_no" = "start_no" AND "pattern" = '{T}/QC/{N:5}/{FY}';

-- admin-grant:begin
-- New key qc.rejection_reason.*; qc.inward.* and qc.rejection_memo.* are in the catalog since role_keys_and_catalog and
-- are re-asserted here for every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('qc.rejection_reason.view'), ('qc.rejection_reason.create'), ('qc.rejection_reason.edit'), ('qc.rejection_reason.export'), ('qc.rejection_reason.print'),
  ('qc.inward.view'), ('qc.inward.create'), ('qc.inward.edit'), ('qc.inward.approve'), ('qc.inward.cancel'), ('qc.inward.export'), ('qc.inward.print'),
  ('qc.rejection_memo.view'), ('qc.rejection_memo.create'), ('qc.rejection_memo.edit'), ('qc.rejection_memo.approve'), ('qc.rejection_memo.cancel'), ('qc.rejection_memo.export'), ('qc.rejection_memo.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions), only roles never saved in Role Master:
-- Quality works on QC inward, rejection memos and the rejection reasons, and sees godowns and locations (already);
-- Stores and Purchase see QC inward and rejection memos (Stores sends the goods back, Purchase decides on a reopen).
-- Approve and cancel are control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('quality', 'qc.inward.view'), ('quality', 'qc.inward.create'), ('quality', 'qc.inward.edit'), ('quality', 'qc.inward.export'), ('quality', 'qc.inward.print'),
  ('quality', 'qc.rejection_memo.view'), ('quality', 'qc.rejection_memo.create'), ('quality', 'qc.rejection_memo.edit'), ('quality', 'qc.rejection_memo.export'), ('quality', 'qc.rejection_memo.print'),
  ('quality', 'qc.rejection_reason.view'), ('quality', 'qc.rejection_reason.create'), ('quality', 'qc.rejection_reason.edit'), ('quality', 'qc.rejection_reason.export'), ('quality', 'qc.rejection_reason.print'),
  ('stores', 'qc.inward.view'), ('stores', 'qc.rejection_memo.view'),
  ('purchase', 'qc.inward.view'), ('purchase', 'qc.rejection_memo.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
