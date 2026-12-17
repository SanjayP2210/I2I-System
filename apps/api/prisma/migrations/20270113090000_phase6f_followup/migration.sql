-- Phase 6 follow-up: the closing-stock journal of the year-end close (its two ledgers, its purpose and its reversal), the cheque
-- return voucher, the Returned status of a receipt, region and industry of a party (Order Report and Invoice Report).

-- AlterTable
ALTER TABLE "mst_party" ADD COLUMN     "industry" TEXT,
ADD COLUMN     "region" TEXT;

-- AlterTable
ALTER TABLE "acc_ledger_mapping" ADD COLUMN     "closing_stock_ledger_id" UUID,
ADD COLUMN     "stock_change_ledger_id" UUID;

-- AlterTable
ALTER TABLE "acc_voucher" ADD COLUMN     "purpose" TEXT,
ADD COLUMN     "reversal_of_id" UUID;

-- AlterTable
ALTER TABLE "acc_receipt" ADD COLUMN     "returned_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "acc_cheque_return" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "voucher_type_id" UUID NOT NULL,
    "doc_no" TEXT,
    "doc_date" DATE NOT NULL,
    "receipt_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "ledger_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "return_reason" TEXT NOT NULL,
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "voucher_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "acc_cheque_return_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "acc_cheque_return_voucher_id_key" ON "acc_cheque_return"("voucher_id");

-- CreateIndex
CREATE INDEX "acc_cheque_return_tenant_id_branch_id_fy_code_status_idx" ON "acc_cheque_return"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "acc_cheque_return_branch_id_idx" ON "acc_cheque_return"("branch_id");

-- CreateIndex
CREATE INDEX "acc_cheque_return_voucher_type_id_idx" ON "acc_cheque_return"("voucher_type_id");

-- CreateIndex
CREATE INDEX "acc_cheque_return_receipt_id_idx" ON "acc_cheque_return"("receipt_id");

-- CreateIndex
CREATE INDEX "acc_cheque_return_party_id_idx" ON "acc_cheque_return"("party_id");

-- CreateIndex
CREATE INDEX "acc_cheque_return_ledger_id_idx" ON "acc_cheque_return"("ledger_id");

-- CreateIndex
CREATE UNIQUE INDEX "acc_cheque_return_tenant_id_branch_id_doc_no_key" ON "acc_cheque_return"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_closing_stock_ledger_id_idx" ON "acc_ledger_mapping"("closing_stock_ledger_id");

-- CreateIndex
CREATE INDEX "acc_ledger_mapping_stock_change_ledger_id_idx" ON "acc_ledger_mapping"("stock_change_ledger_id");

-- CreateIndex
CREATE INDEX "acc_voucher_reversal_of_id_idx" ON "acc_voucher"("reversal_of_id");

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_closing_stock_ledger_id_fkey" FOREIGN KEY ("closing_stock_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_ledger_mapping" ADD CONSTRAINT "acc_ledger_mapping_stock_change_ledger_id_fkey" FOREIGN KEY ("stock_change_ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_voucher_type_id_fkey" FOREIGN KEY ("voucher_type_id") REFERENCES "sys_voucher_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "acc_receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------- checks
ALTER TABLE "acc_voucher" ADD CONSTRAINT "acc_voucher_purpose_check" CHECK ("purpose" IS NULL OR ("purpose" = 'CLOSING_STOCK' AND "reversal_of_id" IS NULL) OR ("purpose" = 'CLOSING_STOCK_REVERSAL' AND "reversal_of_id" IS NOT NULL));
-- One live closing-stock journal per branch and year, and one live reversal of it.
CREATE UNIQUE INDEX "acc_voucher_closing_stock_live" ON "acc_voucher" ("tenant_id", "branch_id", "fy_code") WHERE "purpose" = 'CLOSING_STOCK' AND "status" <> 'CN';
CREATE UNIQUE INDEX "acc_voucher_reversal_live" ON "acc_voucher" ("reversal_of_id") WHERE "reversal_of_id" IS NOT NULL AND "status" <> 'CN';

-- A receipt whose cheque came back is Returned (RT): posted, numbered, and no longer money received.
ALTER TABLE "acc_receipt" DROP CONSTRAINT "acc_receipt_status_check";
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN', 'RT'));
ALTER TABLE "acc_receipt" ADD CONSTRAINT "acc_receipt_returned_check" CHECK (("status" = 'RT') = ("returned_at" IS NOT NULL) AND ("status" <> 'RT' OR ("doc_no" IS NOT NULL AND "allocated_amount" = 0)));

ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_amount_check" CHECK ("amount" > 0);
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_posted_check" CHECK ("status" <> 'AU' OR ("doc_no" IS NOT NULL AND "voucher_id" IS NOT NULL));
ALTER TABLE "acc_cheque_return" ADD CONSTRAINT "acc_cheque_return_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
-- One live cheque return per receipt.
CREATE UNIQUE INDEX "acc_cheque_return_receipt_live" ON "acc_cheque_return" ("receipt_id") WHERE "status" <> 'CN';

-- ---------------------------------------------------------------- standard data for every company
-- The two ledgers of the closing-stock journal (STANDARD_LEDGERS; new companies get them from provisionStandardData).
INSERT INTO "mst_ledger" ("id", "tenant_id", "code", "name", "group", "approval_status")
SELECT gen_random_uuid(), t."id", l."code", l."name", l."group", 'APPROVED'
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('CLOSING-STOCK', 'Closing stock', 'ASSET'),
  ('STOCK-CHANGE', 'Opening and closing stock (profit and loss)', 'INCOME')
) AS l("code", "name", "group")
ON CONFLICT ("tenant_id", "code") DO NOTHING;
UPDATE "acc_ledger_mapping" m SET
  "closing_stock_ledger_id" = (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'CLOSING-STOCK' AND "group" = 'ASSET'),
  "stock_change_ledger_id" = (SELECT "id" FROM "mst_ledger" WHERE "tenant_id" = m."tenant_id" AND "code" = 'STOCK-CHANGE' AND "group" = 'INCOME');

INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", 'CQR', 'Cheque return', 'CQR', 'acc.cheque_return', '0', true FROM "sys_tenant" t
ON CONFLICT ("tenant_id", "code") DO NOTHING;

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key).
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.cheque_return.view'), ('acc.cheque_return.create'), ('acc.cheque_return.edit'), ('acc.cheque_return.approve'), ('acc.cheque_return.cancel'),
  ('acc.cheque_return.export'), ('acc.cheque_return.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions). Only roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.cheque_return.view'), ('acc.cheque_return.create'), ('acc.cheque_return.edit'), ('acc.cheque_return.export'), ('acc.cheque_return.print')
) AS k("permission")
WHERE r."key" = 'accounts' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
