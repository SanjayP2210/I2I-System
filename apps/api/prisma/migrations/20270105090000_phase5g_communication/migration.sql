-- AlterTable
ALTER TABLE "mst_party" ADD COLUMN     "no_promotions" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "com_template" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'TRANSACTIONAL',
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "dlt_template_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "com_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "com_bulk_message" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "template_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "audience" JSONB NOT NULL DEFAULT '{}',
    "remarks" TEXT,
    "recipient_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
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

    CONSTRAINT "com_bulk_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "com_bulk_recipient" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "address" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "com_bulk_recipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "com_message" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "template_id" UUID,
    "bulk_id" UUID,
    "party_id" UUID,
    "address" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "provider_ref" TEXT,
    "error" TEXT,
    "sent_at" TIMESTAMP(3),
    "queued_by" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "com_message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "com_template_tenant_id_code_key" ON "com_template"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "com_bulk_message_tenant_id_branch_id_fy_code_status_idx" ON "com_bulk_message"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "com_bulk_message_branch_id_idx" ON "com_bulk_message"("branch_id");

-- CreateIndex
CREATE INDEX "com_bulk_message_template_id_idx" ON "com_bulk_message"("template_id");

-- CreateIndex
CREATE UNIQUE INDEX "com_bulk_message_tenant_id_branch_id_doc_no_key" ON "com_bulk_message"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE INDEX "com_bulk_recipient_party_id_idx" ON "com_bulk_recipient"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "com_bulk_recipient_doc_id_party_id_key" ON "com_bulk_recipient"("doc_id", "party_id");

-- CreateIndex
CREATE INDEX "com_message_tenant_id_branch_id_status_created_at_idx" ON "com_message"("tenant_id", "branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "com_message_branch_id_idx" ON "com_message"("branch_id");

-- CreateIndex
CREATE INDEX "com_message_template_id_idx" ON "com_message"("template_id");

-- CreateIndex
CREATE INDEX "com_message_bulk_id_idx" ON "com_message"("bulk_id");

-- CreateIndex
CREATE INDEX "com_message_party_id_idx" ON "com_message"("party_id");

-- AddForeignKey
ALTER TABLE "com_bulk_message" ADD CONSTRAINT "com_bulk_message_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "com_bulk_message" ADD CONSTRAINT "com_bulk_message_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "com_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "com_bulk_recipient" ADD CONSTRAINT "com_bulk_recipient_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "com_bulk_message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "com_bulk_recipient" ADD CONSTRAINT "com_bulk_recipient_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "com_template"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_bulk_id_fkey" FOREIGN KEY ("bulk_id") REFERENCES "com_bulk_message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (values in packages/shared communication.ts)
ALTER TABLE "com_template" ADD CONSTRAINT "com_template_channel_check" CHECK ("channel" IN ('EMAIL', 'SMS'));
ALTER TABLE "com_template" ADD CONSTRAINT "com_template_purpose_check" CHECK ("purpose" IN ('TRANSACTIONAL', 'PROMOTIONAL'));
ALTER TABLE "com_bulk_message" ADD CONSTRAINT "com_bulk_message_channel_check" CHECK ("channel" IN ('EMAIL', 'SMS'));
ALTER TABLE "com_bulk_message" ADD CONSTRAINT "com_bulk_message_purpose_check" CHECK ("purpose" IN ('TRANSACTIONAL', 'PROMOTIONAL'));
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_channel_check" CHECK ("channel" IN ('EMAIL', 'SMS'));
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_purpose_check" CHECK ("purpose" IN ('TRANSACTIONAL', 'PROMOTIONAL'));
ALTER TABLE "com_template" ADD CONSTRAINT "com_template_subject_check" CHECK (("channel" = 'EMAIL') = ("subject" IS NOT NULL));
ALTER TABLE "com_bulk_message" ADD CONSTRAINT "com_bulk_message_status_check" CHECK ("status" IN ('DR', 'SB', 'AU', 'RJ', 'CN'));
ALTER TABLE "com_bulk_message" ADD CONSTRAINT "com_bulk_message_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_status_check" CHECK ("status" IN ('QUEUED', 'SENT', 'FAILED', 'CANCELLED'));
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_sent_check" CHECK ("status" <> 'SENT' OR "sent_at" IS NOT NULL);

-- admin-grant:begin
-- New keys sys.message_template.*, sys.message.* and sys.bulk_message.*.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sys.message_template.view'),
  ('sys.message_template.create'),
  ('sys.message_template.edit'),
  ('sys.message_template.export'),
  ('sys.message_template.print'),
  ('sys.message.view'),
  ('sys.message.create'),
  ('sys.message.export'),
  ('sys.bulk_message.view'),
  ('sys.bulk_message.create'),
  ('sys.bulk_message.edit'),
  ('sys.bulk_message.approve'),
  ('sys.bulk_message.cancel'),
  ('sys.bulk_message.export'),
  ('sys.bulk_message.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles never saved in Role Master start as a new company's do (defaultRolePermissions). Approve and cancel are
-- control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('sales', 'sys.message_template.view'),
  ('sales', 'sys.message_template.create'),
  ('sales', 'sys.message_template.edit'),
  ('sales', 'sys.message_template.export'),
  ('sales', 'sys.message_template.print'),
  ('sales', 'sys.message.view'),
  ('sales', 'sys.message.create'),
  ('sales', 'sys.message.export'),
  ('sales', 'sys.bulk_message.view'),
  ('sales', 'sys.bulk_message.create'),
  ('sales', 'sys.bulk_message.edit'),
  ('sales', 'sys.bulk_message.export'),
  ('sales', 'sys.bulk_message.print')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
