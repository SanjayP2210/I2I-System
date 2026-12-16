-- CreateTable
CREATE TABLE "sal_activity" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "party_id" UUID,
    "prospect_name" TEXT,
    "contact_person" TEXT,
    "contact_phone" TEXT,
    "contact_email" TEXT,
    "address" TEXT,
    "source" TEXT,
    "exhibition" TEXT,
    "visit_type" TEXT,
    "inquiry_id" UUID,
    "owner_id" UUID NOT NULL,
    "team_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "intro_remarks" TEXT,
    "conclusion" TEXT,
    "remarks" TEXT,
    "next_action" TEXT,
    "next_action_on" DATE,
    "status" TEXT NOT NULL DEFAULT 'OP',
    "reason" TEXT,
    "close_remarks" TEXT,
    "closed_on" DATE,
    "closed_by" UUID,
    "entered_by" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sal_activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sal_activity_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "uom_id" UUID NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "remarks" TEXT,
    "quotation_required" BOOLEAN NOT NULL DEFAULT false,
    "quotation_id" UUID,
    "service_required" BOOLEAN NOT NULL DEFAULT false,
    "service_request_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sal_activity_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sal_activity_tenant_id_branch_id_fy_code_kind_status_idx" ON "sal_activity"("tenant_id", "branch_id", "fy_code", "kind", "status");

-- CreateIndex
CREATE INDEX "sal_activity_branch_id_idx" ON "sal_activity"("branch_id");

-- CreateIndex
CREATE INDEX "sal_activity_party_id_idx" ON "sal_activity"("party_id");

-- CreateIndex
CREATE INDEX "sal_activity_inquiry_id_idx" ON "sal_activity"("inquiry_id");

-- CreateIndex
CREATE INDEX "sal_activity_owner_id_next_action_on_idx" ON "sal_activity"("owner_id", "next_action_on");

-- CreateIndex
CREATE UNIQUE INDEX "sal_activity_tenant_id_branch_id_doc_no_key" ON "sal_activity"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "sal_activity_line_item_id_idx" ON "sal_activity_line"("item_id");

-- CreateIndex
CREATE INDEX "sal_activity_line_uom_id_idx" ON "sal_activity_line"("uom_id");

-- CreateIndex
CREATE INDEX "sal_activity_line_quotation_id_idx" ON "sal_activity_line"("quotation_id");

-- CreateIndex
CREATE INDEX "sal_activity_line_service_request_id_idx" ON "sal_activity_line"("service_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "sal_activity_line_doc_id_seq_key" ON "sal_activity_line"("doc_id", "seq");

-- AddForeignKey
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "sal_activity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "sys_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity_line" ADD CONSTRAINT "sal_activity_line_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "sal_activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity_line" ADD CONSTRAINT "sal_activity_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity_line" ADD CONSTRAINT "sal_activity_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity_line" ADD CONSTRAINT "sal_activity_line_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "sal_quotation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_activity_line" ADD CONSTRAINT "sal_activity_line_service_request_id_fkey" FOREIGN KEY ("service_request_id") REFERENCES "ser_service_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (values in packages/shared activity.ts)
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_kind_check" CHECK (("kind" = 'INQUIRY' AND "source" IS NOT NULL AND "visit_type" IS NULL AND "inquiry_id" IS NULL) OR ("kind" = 'VISIT' AND "visit_type" IS NOT NULL AND "source" IS NULL));
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_source_check" CHECK ("source" IS NULL OR "source" IN ('EMAIL', 'PHONE', 'VERBAL', 'WEBSITE', 'EXHIBITION', 'VISIT', 'REFERENCE', 'OTHER'));
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_visit_type_check" CHECK ("visit_type" IS NULL OR "visit_type" IN ('SALES', 'SERVICE', 'TRAVELLING', 'CONFERENCE', 'VENDOR_INSPECTION', 'OTHER'));
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_party_check" CHECK (("party_id" IS NULL) <> ("prospect_name" IS NULL));
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_status_check" CHECK ("status" IN ('OP', 'CL', 'CN'));
ALTER TABLE "sal_activity" ADD CONSTRAINT "sal_activity_closed_check" CHECK ("status" <> 'CL' OR ("closed_on" IS NOT NULL AND "close_remarks" IS NOT NULL));
ALTER TABLE "sal_activity_line" ADD CONSTRAINT "sal_activity_line_qty_check" CHECK ("qty" > 0);

-- admin-grant:begin
-- sal.inquiry.* and sal.visit.* are in the catalog since role_keys_and_catalog; re-asserted now that the screens are built.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sal.inquiry.view'),
  ('sal.inquiry.create'),
  ('sal.inquiry.edit'),
  ('sal.inquiry.approve'),
  ('sal.inquiry.cancel'),
  ('sal.inquiry.export'),
  ('sal.inquiry.print'),
  ('sal.visit.view'),
  ('sal.visit.create'),
  ('sal.visit.edit'),
  ('sal.visit.approve'),
  ('sal.visit.cancel'),
  ('sal.visit.export'),
  ('sal.visit.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles never saved in Role Master start as a new company's do (defaultRolePermissions). Approve and cancel are
-- control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('sales', 'sal.inquiry.view'),
  ('sales', 'sal.inquiry.create'),
  ('sales', 'sal.inquiry.edit'),
  ('sales', 'sal.inquiry.export'),
  ('sales', 'sal.inquiry.print'),
  ('sales', 'sal.visit.view'),
  ('sales', 'sal.visit.create'),
  ('sales', 'sal.visit.edit'),
  ('sales', 'sal.visit.export'),
  ('sales', 'sal.visit.print'),
  ('service', 'sal.visit.view'),
  ('service', 'sal.visit.create'),
  ('service', 'sal.visit.edit'),
  ('service', 'sal.visit.export'),
  ('service', 'sal.visit.print'),
  ('service', 'sal.inquiry.view'),
  ('sales', 'mst.item.view'),
  ('sales', 'ser.service_request.view')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
