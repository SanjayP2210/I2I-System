-- Number Series page: each series row owns its pattern and restart rule (06_FLOWS "Number series").
ALTER TABLE "sys_number_series" ADD COLUMN "restart_rule" TEXT NOT NULL DEFAULT 'FY';
ALTER TABLE "sys_number_series" ADD CONSTRAINT "sys_number_series_restart_rule_check" CHECK ("restart_rule" IN ('FY', 'CONTINUE'));
ALTER TABLE "sys_number_series" ADD COLUMN "start_no" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "sys_number_series" ADD CONSTRAINT "sys_number_series_next_no_check" CHECK ("start_no" >= 1 AND "next_no" >= "start_no");

-- Approval Rules page: who approves a document type, step by step, for an amount band (WorkflowModule).
CREATE TABLE "sys_approval_rule" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_type" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "min_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "max_amount" DECIMAL(18,2),
    "role_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "sys_approval_rule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sys_approval_rule_band_check" CHECK ("step" >= 1 AND "min_amount" >= 0 AND ("max_amount" IS NULL OR "max_amount" >= "min_amount"))
);
CREATE INDEX "sys_approval_rule_tenant_id_doc_type_step_idx" ON "sys_approval_rule"("tenant_id", "doc_type", "step");
CREATE INDEX "sys_approval_rule_role_id_idx" ON "sys_approval_rule"("role_id");
ALTER TABLE "sys_approval_rule" ADD CONSTRAINT "sys_approval_rule_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "sys_role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sys.numbering.view'), ('sys.numbering.create'), ('sys.numbering.edit'),
  ('sys.approval_rule.view'), ('sys.approval_rule.create'), ('sys.approval_rule.edit')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end
