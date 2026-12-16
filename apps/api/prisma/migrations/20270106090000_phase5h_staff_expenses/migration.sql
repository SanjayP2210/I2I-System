-- CreateTable
CREATE TABLE "exp_claim" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "claim_type" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "payee_party_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "tour_from" DATE,
    "tour_to" DATE,
    "vehicle_no" TEXT,
    "tour_advance_id" UUID,
    "remarks" TEXT,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "voucher_id" UUID,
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

    CONSTRAINT "exp_claim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exp_claim_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "line_date" DATE,
    "description" TEXT NOT NULL,
    "ledger_id" UUID,
    "from_place" TEXT,
    "to_place" TEXT,
    "mode" TEXT,
    "qty" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL,
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "exp_claim_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exp_claim_tenant_id_branch_id_fy_code_claim_type_status_idx" ON "exp_claim"("tenant_id", "branch_id", "fy_code", "claim_type", "status");

-- CreateIndex
CREATE INDEX "exp_claim_branch_id_idx" ON "exp_claim"("branch_id");

-- CreateIndex
CREATE INDEX "exp_claim_user_id_idx" ON "exp_claim"("user_id");

-- CreateIndex
CREATE INDEX "exp_claim_payee_party_id_idx" ON "exp_claim"("payee_party_id");

-- CreateIndex
CREATE INDEX "exp_claim_tour_advance_id_idx" ON "exp_claim"("tour_advance_id");

-- CreateIndex
CREATE INDEX "exp_claim_voucher_id_idx" ON "exp_claim"("voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "exp_claim_tenant_id_branch_id_doc_no_key" ON "exp_claim"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "exp_claim_line_ledger_id_idx" ON "exp_claim_line"("ledger_id");

-- CreateIndex
CREATE UNIQUE INDEX "exp_claim_line_doc_id_seq_key" ON "exp_claim_line"("doc_id", "seq");

-- AddForeignKey
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sys_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_payee_party_id_fkey" FOREIGN KEY ("payee_party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_tour_advance_id_fkey" FOREIGN KEY ("tour_advance_id") REFERENCES "exp_claim"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "acc_voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_claim_line" ADD CONSTRAINT "exp_claim_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "exp_claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_claim_line" ADD CONSTRAINT "exp_claim_line_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "mst_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (values in packages/shared expenses.ts)
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_type_check" CHECK ("claim_type" IN ('CASH_VOUCHER', 'PETROL', 'TA', 'TOUR_ADVANCE'));
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_total_check" CHECK ("total" >= 0);
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_advance_check" CHECK (("claim_type" <> 'TOUR_ADVANCE' OR ("tour_from" IS NOT NULL AND "tour_to" IS NOT NULL AND "tour_to" >= "tour_from" AND "tour_advance_id" IS NULL)) AND ("tour_advance_id" IS NULL OR "claim_type" = 'TA'));
ALTER TABLE "exp_claim" ADD CONSTRAINT "exp_claim_voucher_check" CHECK ("status" <> 'AU' OR "claim_type" = 'TOUR_ADVANCE' OR "voucher_id" IS NOT NULL);
ALTER TABLE "exp_claim_line" ADD CONSTRAINT "exp_claim_line_amount_check" CHECK ("qty" > 0 AND "rate" >= 0 AND "amount" > 0);

-- admin-grant:begin
-- exp.* is in the catalog since role_keys_and_catalog; re-asserted now that the screens are built. Every user has staff expenses (05 base access): every seeded role gets the working actions; approving is the reporting head's, with the key granted in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('exp.cash_voucher.view'),
  ('exp.cash_voucher.create'),
  ('exp.cash_voucher.edit'),
  ('exp.cash_voucher.approve'),
  ('exp.cash_voucher.cancel'),
  ('exp.cash_voucher.export'),
  ('exp.cash_voucher.print'),
  ('exp.petrol_bill.view'),
  ('exp.petrol_bill.create'),
  ('exp.petrol_bill.edit'),
  ('exp.petrol_bill.approve'),
  ('exp.petrol_bill.cancel'),
  ('exp.petrol_bill.export'),
  ('exp.petrol_bill.print'),
  ('exp.ta_bill.view'),
  ('exp.ta_bill.create'),
  ('exp.ta_bill.edit'),
  ('exp.ta_bill.approve'),
  ('exp.ta_bill.cancel'),
  ('exp.ta_bill.export'),
  ('exp.ta_bill.print'),
  ('exp.tour_advance.view'),
  ('exp.tour_advance.create'),
  ('exp.tour_advance.edit'),
  ('exp.tour_advance.approve'),
  ('exp.tour_advance.cancel'),
  ('exp.tour_advance.export'),
  ('exp.tour_advance.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles never saved in Role Master start as a new company's do (defaultRolePermissions). Approve and cancel are
-- control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('owner', 'exp.cash_voucher.view'),
  ('owner', 'exp.cash_voucher.create'),
  ('owner', 'exp.cash_voucher.edit'),
  ('owner', 'exp.cash_voucher.export'),
  ('owner', 'exp.cash_voucher.print'),
  ('sales', 'exp.cash_voucher.view'),
  ('sales', 'exp.cash_voucher.create'),
  ('sales', 'exp.cash_voucher.edit'),
  ('sales', 'exp.cash_voucher.export'),
  ('sales', 'exp.cash_voucher.print'),
  ('order_control', 'exp.cash_voucher.view'),
  ('order_control', 'exp.cash_voucher.create'),
  ('order_control', 'exp.cash_voucher.edit'),
  ('order_control', 'exp.cash_voucher.export'),
  ('order_control', 'exp.cash_voucher.print'),
  ('design', 'exp.cash_voucher.view'),
  ('design', 'exp.cash_voucher.create'),
  ('design', 'exp.cash_voucher.edit'),
  ('design', 'exp.cash_voucher.export'),
  ('design', 'exp.cash_voucher.print'),
  ('production', 'exp.cash_voucher.view'),
  ('production', 'exp.cash_voucher.create'),
  ('production', 'exp.cash_voucher.edit'),
  ('production', 'exp.cash_voucher.export'),
  ('production', 'exp.cash_voucher.print'),
  ('purchase', 'exp.cash_voucher.view'),
  ('purchase', 'exp.cash_voucher.create'),
  ('purchase', 'exp.cash_voucher.edit'),
  ('purchase', 'exp.cash_voucher.export'),
  ('purchase', 'exp.cash_voucher.print'),
  ('stores', 'exp.cash_voucher.view'),
  ('stores', 'exp.cash_voucher.create'),
  ('stores', 'exp.cash_voucher.edit'),
  ('stores', 'exp.cash_voucher.export'),
  ('stores', 'exp.cash_voucher.print'),
  ('quality', 'exp.cash_voucher.view'),
  ('quality', 'exp.cash_voucher.create'),
  ('quality', 'exp.cash_voucher.edit'),
  ('quality', 'exp.cash_voucher.export'),
  ('quality', 'exp.cash_voucher.print'),
  ('billing', 'exp.cash_voucher.view'),
  ('billing', 'exp.cash_voucher.create'),
  ('billing', 'exp.cash_voucher.edit'),
  ('billing', 'exp.cash_voucher.export'),
  ('billing', 'exp.cash_voucher.print'),
  ('accounts', 'exp.cash_voucher.view'),
  ('accounts', 'exp.cash_voucher.create'),
  ('accounts', 'exp.cash_voucher.edit'),
  ('accounts', 'exp.cash_voucher.export'),
  ('accounts', 'exp.cash_voucher.print'),
  ('service', 'exp.cash_voucher.view'),
  ('service', 'exp.cash_voucher.create'),
  ('service', 'exp.cash_voucher.edit'),
  ('service', 'exp.cash_voucher.export'),
  ('service', 'exp.cash_voucher.print'),
  ('owner', 'exp.petrol_bill.view'),
  ('owner', 'exp.petrol_bill.create'),
  ('owner', 'exp.petrol_bill.edit'),
  ('owner', 'exp.petrol_bill.export'),
  ('owner', 'exp.petrol_bill.print'),
  ('sales', 'exp.petrol_bill.view'),
  ('sales', 'exp.petrol_bill.create'),
  ('sales', 'exp.petrol_bill.edit'),
  ('sales', 'exp.petrol_bill.export'),
  ('sales', 'exp.petrol_bill.print'),
  ('order_control', 'exp.petrol_bill.view'),
  ('order_control', 'exp.petrol_bill.create'),
  ('order_control', 'exp.petrol_bill.edit'),
  ('order_control', 'exp.petrol_bill.export'),
  ('order_control', 'exp.petrol_bill.print'),
  ('design', 'exp.petrol_bill.view'),
  ('design', 'exp.petrol_bill.create'),
  ('design', 'exp.petrol_bill.edit'),
  ('design', 'exp.petrol_bill.export'),
  ('design', 'exp.petrol_bill.print'),
  ('production', 'exp.petrol_bill.view'),
  ('production', 'exp.petrol_bill.create'),
  ('production', 'exp.petrol_bill.edit'),
  ('production', 'exp.petrol_bill.export'),
  ('production', 'exp.petrol_bill.print'),
  ('purchase', 'exp.petrol_bill.view'),
  ('purchase', 'exp.petrol_bill.create'),
  ('purchase', 'exp.petrol_bill.edit'),
  ('purchase', 'exp.petrol_bill.export'),
  ('purchase', 'exp.petrol_bill.print'),
  ('stores', 'exp.petrol_bill.view'),
  ('stores', 'exp.petrol_bill.create'),
  ('stores', 'exp.petrol_bill.edit'),
  ('stores', 'exp.petrol_bill.export'),
  ('stores', 'exp.petrol_bill.print'),
  ('quality', 'exp.petrol_bill.view'),
  ('quality', 'exp.petrol_bill.create'),
  ('quality', 'exp.petrol_bill.edit'),
  ('quality', 'exp.petrol_bill.export'),
  ('quality', 'exp.petrol_bill.print'),
  ('billing', 'exp.petrol_bill.view'),
  ('billing', 'exp.petrol_bill.create'),
  ('billing', 'exp.petrol_bill.edit'),
  ('billing', 'exp.petrol_bill.export'),
  ('billing', 'exp.petrol_bill.print'),
  ('accounts', 'exp.petrol_bill.view'),
  ('accounts', 'exp.petrol_bill.create'),
  ('accounts', 'exp.petrol_bill.edit'),
  ('accounts', 'exp.petrol_bill.export'),
  ('accounts', 'exp.petrol_bill.print'),
  ('service', 'exp.petrol_bill.view'),
  ('service', 'exp.petrol_bill.create'),
  ('service', 'exp.petrol_bill.edit'),
  ('service', 'exp.petrol_bill.export'),
  ('service', 'exp.petrol_bill.print'),
  ('owner', 'exp.ta_bill.view'),
  ('owner', 'exp.ta_bill.create'),
  ('owner', 'exp.ta_bill.edit'),
  ('owner', 'exp.ta_bill.export'),
  ('owner', 'exp.ta_bill.print'),
  ('sales', 'exp.ta_bill.view'),
  ('sales', 'exp.ta_bill.create'),
  ('sales', 'exp.ta_bill.edit'),
  ('sales', 'exp.ta_bill.export'),
  ('sales', 'exp.ta_bill.print'),
  ('order_control', 'exp.ta_bill.view'),
  ('order_control', 'exp.ta_bill.create'),
  ('order_control', 'exp.ta_bill.edit'),
  ('order_control', 'exp.ta_bill.export'),
  ('order_control', 'exp.ta_bill.print'),
  ('design', 'exp.ta_bill.view'),
  ('design', 'exp.ta_bill.create'),
  ('design', 'exp.ta_bill.edit'),
  ('design', 'exp.ta_bill.export'),
  ('design', 'exp.ta_bill.print'),
  ('production', 'exp.ta_bill.view'),
  ('production', 'exp.ta_bill.create'),
  ('production', 'exp.ta_bill.edit'),
  ('production', 'exp.ta_bill.export'),
  ('production', 'exp.ta_bill.print'),
  ('purchase', 'exp.ta_bill.view'),
  ('purchase', 'exp.ta_bill.create'),
  ('purchase', 'exp.ta_bill.edit'),
  ('purchase', 'exp.ta_bill.export'),
  ('purchase', 'exp.ta_bill.print'),
  ('stores', 'exp.ta_bill.view'),
  ('stores', 'exp.ta_bill.create'),
  ('stores', 'exp.ta_bill.edit'),
  ('stores', 'exp.ta_bill.export'),
  ('stores', 'exp.ta_bill.print'),
  ('quality', 'exp.ta_bill.view'),
  ('quality', 'exp.ta_bill.create'),
  ('quality', 'exp.ta_bill.edit'),
  ('quality', 'exp.ta_bill.export'),
  ('quality', 'exp.ta_bill.print'),
  ('billing', 'exp.ta_bill.view'),
  ('billing', 'exp.ta_bill.create'),
  ('billing', 'exp.ta_bill.edit'),
  ('billing', 'exp.ta_bill.export'),
  ('billing', 'exp.ta_bill.print'),
  ('accounts', 'exp.ta_bill.view'),
  ('accounts', 'exp.ta_bill.create'),
  ('accounts', 'exp.ta_bill.edit'),
  ('accounts', 'exp.ta_bill.export'),
  ('accounts', 'exp.ta_bill.print'),
  ('service', 'exp.ta_bill.view'),
  ('service', 'exp.ta_bill.create'),
  ('service', 'exp.ta_bill.edit'),
  ('service', 'exp.ta_bill.export'),
  ('service', 'exp.ta_bill.print'),
  ('owner', 'exp.tour_advance.view'),
  ('owner', 'exp.tour_advance.create'),
  ('owner', 'exp.tour_advance.edit'),
  ('owner', 'exp.tour_advance.export'),
  ('owner', 'exp.tour_advance.print'),
  ('sales', 'exp.tour_advance.view'),
  ('sales', 'exp.tour_advance.create'),
  ('sales', 'exp.tour_advance.edit'),
  ('sales', 'exp.tour_advance.export'),
  ('sales', 'exp.tour_advance.print'),
  ('order_control', 'exp.tour_advance.view'),
  ('order_control', 'exp.tour_advance.create'),
  ('order_control', 'exp.tour_advance.edit'),
  ('order_control', 'exp.tour_advance.export'),
  ('order_control', 'exp.tour_advance.print'),
  ('design', 'exp.tour_advance.view'),
  ('design', 'exp.tour_advance.create'),
  ('design', 'exp.tour_advance.edit'),
  ('design', 'exp.tour_advance.export'),
  ('design', 'exp.tour_advance.print'),
  ('production', 'exp.tour_advance.view'),
  ('production', 'exp.tour_advance.create'),
  ('production', 'exp.tour_advance.edit'),
  ('production', 'exp.tour_advance.export'),
  ('production', 'exp.tour_advance.print'),
  ('purchase', 'exp.tour_advance.view'),
  ('purchase', 'exp.tour_advance.create'),
  ('purchase', 'exp.tour_advance.edit'),
  ('purchase', 'exp.tour_advance.export'),
  ('purchase', 'exp.tour_advance.print'),
  ('stores', 'exp.tour_advance.view'),
  ('stores', 'exp.tour_advance.create'),
  ('stores', 'exp.tour_advance.edit'),
  ('stores', 'exp.tour_advance.export'),
  ('stores', 'exp.tour_advance.print'),
  ('quality', 'exp.tour_advance.view'),
  ('quality', 'exp.tour_advance.create'),
  ('quality', 'exp.tour_advance.edit'),
  ('quality', 'exp.tour_advance.export'),
  ('quality', 'exp.tour_advance.print'),
  ('billing', 'exp.tour_advance.view'),
  ('billing', 'exp.tour_advance.create'),
  ('billing', 'exp.tour_advance.edit'),
  ('billing', 'exp.tour_advance.export'),
  ('billing', 'exp.tour_advance.print'),
  ('accounts', 'exp.tour_advance.view'),
  ('accounts', 'exp.tour_advance.create'),
  ('accounts', 'exp.tour_advance.edit'),
  ('accounts', 'exp.tour_advance.export'),
  ('accounts', 'exp.tour_advance.print'),
  ('service', 'exp.tour_advance.view'),
  ('service', 'exp.tour_advance.create'),
  ('service', 'exp.tour_advance.edit'),
  ('service', 'exp.tour_advance.export'),
  ('service', 'exp.tour_advance.print')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
