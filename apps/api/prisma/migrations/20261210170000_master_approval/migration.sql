-- Master approval (05_ROLES_PERMISSIONS "Master approval"): maker-checker on parties, items and ledgers, when the
-- company setting masterApprovalRequired is on. Existing rows are approved, so nothing changes until a company turns it on.
ALTER TABLE "mst_party" ADD COLUMN "approval_status" TEXT NOT NULL DEFAULT 'APPROVED',
    ADD COLUMN "entered_by" UUID,
    ADD COLUMN "approved_by" UUID,
    ADD COLUMN "approved_at" TIMESTAMP(3),
    ADD COLUMN "reject_reason" TEXT;
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_approval_status_check" CHECK ("approval_status" IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'));
CREATE INDEX "mst_party_tenant_id_approval_status_idx" ON "mst_party"("tenant_id", "approval_status");
UPDATE "mst_party" SET "entered_by" = COALESCE("updated_by", "created_by");
ALTER TABLE "mst_item" ADD COLUMN "approval_status" TEXT NOT NULL DEFAULT 'APPROVED',
    ADD COLUMN "entered_by" UUID,
    ADD COLUMN "approved_by" UUID,
    ADD COLUMN "approved_at" TIMESTAMP(3),
    ADD COLUMN "reject_reason" TEXT;
ALTER TABLE "mst_item" ADD CONSTRAINT "mst_item_approval_status_check" CHECK ("approval_status" IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'));
CREATE INDEX "mst_item_tenant_id_approval_status_idx" ON "mst_item"("tenant_id", "approval_status");
UPDATE "mst_item" SET "entered_by" = COALESCE("updated_by", "created_by");
ALTER TABLE "mst_ledger" ADD COLUMN "approval_status" TEXT NOT NULL DEFAULT 'APPROVED',
    ADD COLUMN "entered_by" UUID,
    ADD COLUMN "approved_by" UUID,
    ADD COLUMN "approved_at" TIMESTAMP(3),
    ADD COLUMN "reject_reason" TEXT;
ALTER TABLE "mst_ledger" ADD CONSTRAINT "mst_ledger_approval_status_check" CHECK ("approval_status" IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'));
CREATE INDEX "mst_ledger_tenant_id_approval_status_idx" ON "mst_ledger"("tenant_id", "approval_status");
UPDATE "mst_ledger" SET "entered_by" = COALESCE("updated_by", "created_by");
