-- DropIndex
DROP INDEX "sys_number_series_tenant_id_doc_type_fy_code_key";

-- AlterTable
ALTER TABLE "sys_branch" ADD COLUMN     "state_code" TEXT;

-- AlterTable
ALTER TABLE "sys_fy" ADD COLUMN     "is_open" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "sys_user" DROP COLUMN "branch_id";

-- CreateTable
CREATE TABLE "sys_user_branch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sys_user_branch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sys_user_branch_branch_id_idx" ON "sys_user_branch"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "sys_user_branch_user_id_branch_id_key" ON "sys_user_branch"("user_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "sys_number_series_tenant_id_branch_id_doc_type_fy_code_key" ON "sys_number_series"("tenant_id", "branch_id", "doc_type", "fy_code");

-- AddForeignKey
ALTER TABLE "sys_user_branch" ADD CONSTRAINT "sys_user_branch_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sys_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sys_user_branch" ADD CONSTRAINT "sys_user_branch_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------------------------
-- Data.
-- ---------------------------------------------------------------------------------------------------------------

-- Existing users keep working where they could before: every active branch of their company.
INSERT INTO "sys_user_branch" ("id", "tenant_id", "user_id", "branch_id")
SELECT gen_random_uuid(), u."tenant_id", u."id", b."id"
FROM "sys_user" u JOIN "sys_branch" b ON b."tenant_id" = u."tenant_id" AND b."is_active" = true
ON CONFLICT ("user_id", "branch_id") DO NOTHING;

-- A branch with a GSTIN takes its state code from it.
UPDATE "sys_branch" SET "state_code" = substring("gstin" from 1 for 2) WHERE "gstin" ~ '^[0-9]{2}' AND "state_code" IS NULL;

-- admin-grant:begin
-- New permission keys (Branches and Financial Years) go to every company's admin role, as each migration that adds
-- keys to the catalog must (05_ROLES_PERMISSIONS). Re-run by test/admin-grants.e2e-spec.ts.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r
CROSS JOIN (VALUES
  ('sys.branch.view'), ('sys.branch.create'), ('sys.branch.edit'), ('sys.branch.export'), ('sys.branch.print'),
  ('sys.fy.view'), ('sys.fy.create'), ('sys.fy.edit'), ('sys.fy.export'), ('sys.fy.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end
