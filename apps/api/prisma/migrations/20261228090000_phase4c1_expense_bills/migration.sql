-- AlterTable
ALTER TABLE "int_einvoice_log" ADD COLUMN     "note_id" UUID,
ALTER COLUMN "invoice_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "acc_vendor_bill" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'GOODS';

-- AlterTable
ALTER TABLE "acc_vendor_bill_line" ADD COLUMN     "description" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'GRN',
ADD COLUMN     "ledger_id" UUID,
ALTER COLUMN "grn_line_id" DROP NOT NULL,
ALTER COLUMN "item_id" DROP NOT NULL,
ALTER COLUMN "uom_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "acc_note" ADD COLUMN     "ack_date" TIMESTAMP(3),
ADD COLUMN     "ack_no" TEXT,
ADD COLUMN     "einvoice_status" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN     "irn" TEXT,
ADD COLUMN     "irn_at" TIMESTAMP(3),
ADD COLUMN     "irn_cancelled_at" TIMESTAMP(3),
ADD COLUMN     "signed_qr" TEXT;

-- CreateTable
CREATE TABLE "acc_tds_challan" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "section_code" TEXT NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "challan_no" TEXT NOT NULL,
    "challan_date" DATE NOT NULL,
    "bsr_code" TEXT NOT NULL,
    "paid_on" DATE NOT NULL,
    "tds_amount" DECIMAL(18,2) NOT NULL,
    "interest" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "fee" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "remarks" TEXT,
    "inactive_reason" TEXT,
    "entered_by" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_tds_challan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "acc_tds_challan_tenant_id_branch_id_fy_code_section_code_idx" ON "acc_tds_challan"("tenant_id", "branch_id", "fy_code", "section_code");

-- CreateIndex
CREATE INDEX "acc_tds_challan_branch_id_idx" ON "acc_tds_challan"("branch_id");

-- CreateIndex
CREATE INDEX "int_einvoice_log_note_id_idx" ON "int_einvoice_log"("note_id");

-- CreateIndex
CREATE INDEX "acc_vendor_bill_line_ledger_id_idx" ON "acc_vendor_bill_line"("ledger_id");

-- CreateIndex
CREATE INDEX "acc_note_tenant_id_einvoice_status_idx" ON "acc_note"("tenant_id", "einvoice_status");

-- AddForeignKey
ALTER TABLE "int_einvoice_log" ADD CONSTRAINT "int_einvoice_log_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "acc_note"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_tds_challan" ADD CONSTRAINT "acc_tds_challan_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---------------------------------------------------------------- checks (values in packages/shared payables.ts and dispatch.ts)
-- A bill is a goods bill (any GRN line) or an expense bill (expense lines only).
ALTER TABLE "acc_vendor_bill" ADD CONSTRAINT "acc_vendor_bill_kind_check" CHECK ("kind" IN ('GOODS', 'EXPENSE'));
-- A GRN line names its GRN line, item and unit and no expense ledger; an expense line names its expense ledger and a
-- description, and never an item or a GRN line (a stock item is billed only from its accepted GRN line).
ALTER TABLE "acc_vendor_bill_line" ADD CONSTRAINT "acc_vendor_bill_line_kind_check" CHECK (
  ("kind" = 'GRN' AND "grn_line_id" IS NOT NULL AND "item_id" IS NOT NULL AND "uom_id" IS NOT NULL AND "ledger_id" IS NULL)
  OR ("kind" = 'EXPENSE' AND "grn_line_id" IS NULL AND "item_id" IS NULL AND "po_line_id" IS NULL AND "ledger_id" IS NOT NULL AND "description" IS NOT NULL)
);
-- A job is for exactly one invoice or one note.
ALTER TABLE "int_einvoice_log" ADD CONSTRAINT "int_einvoice_log_source_check" CHECK (num_nonnulls("invoice_id", "note_id") = 1);
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_einvoice_status_check" CHECK ("einvoice_status" IN ('NOT_REQUIRED', 'PENDING', 'GENERATED', 'FAILED', 'CANCEL_PENDING', 'CANCELLED', 'CANCEL_FAILED'));
-- Only a credit note gets an IRN.
ALTER TABLE "acc_note" ADD CONSTRAINT "acc_note_einvoice_kind_check" CHECK ("einvoice_status" = 'NOT_REQUIRED' OR "kind" = 'CREDIT');

ALTER TABLE "acc_tds_challan" ADD CONSTRAINT "acc_tds_challan_amount_check" CHECK ("tds_amount" > 0 AND "interest" >= 0 AND "fee" >= 0 AND "total" = "tds_amount" + "interest" + "fee");
ALTER TABLE "acc_tds_challan" ADD CONSTRAINT "acc_tds_challan_dates_check" CHECK ("period_to" >= "period_from" AND "paid_on" >= "period_from");
ALTER TABLE "acc_tds_challan" ADD CONSTRAINT "acc_tds_challan_bsr_code_check" CHECK ("bsr_code" ~ '^[0-9]{7}$');
ALTER TABLE "acc_tds_challan" ADD CONSTRAINT "acc_tds_challan_inactive_check" CHECK ("is_active" OR "inactive_reason" IS NOT NULL);
-- A challan (BSR code, date and serial number) is entered once per company while active.
CREATE UNIQUE INDEX "acc_tds_challan_identity_key" ON "acc_tds_challan"("tenant_id", "bsr_code", "challan_date", "challan_no") WHERE "is_active";

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key).
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.tds_challan.view'), ('acc.tds_challan.create'), ('acc.tds_challan.edit'), ('acc.tds_challan.export'), ('acc.tds_challan.print'),
  ('acc.tds_return.view'), ('acc.tds_return.export'), ('acc.tds_return.print'),
  ('acc.note_einvoice.view'), ('acc.note_einvoice.create')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Accounts role starts as a new company's does (defaultRolePermissions): challans, the TDS return and the
-- credit note e-invoice to work. Only seeded roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.tds_challan.view'), ('acc.tds_challan.create'), ('acc.tds_challan.edit'), ('acc.tds_challan.export'), ('acc.tds_challan.print'),
  ('acc.tds_return.view'), ('acc.tds_return.export'), ('acc.tds_return.print'),
  ('acc.note_einvoice.view'), ('acc.note_einvoice.create')
) AS k("permission")
WHERE r."key" = 'accounts' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
