-- AlterTable
ALTER TABLE "mst_item" ALTER COLUMN "sales_rate" SET DATA TYPE DECIMAL(18,4),
ALTER COLUMN "purchase_rate" SET DATA TYPE DECIMAL(18,4);

-- AlterTable
ALTER TABLE "mst_ledger" ALTER COLUMN "opening_balance" SET DATA TYPE DECIMAL(18,2);

-- AlterTable
ALTER TABLE "sys_audit_log" ADD COLUMN     "created_by" UUID,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "row_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" UUID;

-- AlterTable
ALTER TABLE "sys_fy" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "sys_number_series" ADD COLUMN     "branch_id" UUID,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "sys_role_hidden_field" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" UUID,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "row_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" UUID;

-- AlterTable
ALTER TABLE "sys_role_permission" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" UUID,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "row_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" UUID,
ALTER COLUMN "approval_limit" SET DATA TYPE DECIMAL(18,2);

-- AlterTable
ALTER TABLE "sys_user_device" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable: sys_user_role gets its own id and tenant_id. Existing rows take a new id and their user's tenant.
ALTER TABLE "sys_user_role" DROP CONSTRAINT "sys_user_role_pkey",
ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" UUID,
ADD COLUMN     "id" UUID NOT NULL DEFAULT gen_random_uuid(),
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "row_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "tenant_id" UUID,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" UUID;
UPDATE "sys_user_role" ur SET "tenant_id" = u."tenant_id" FROM "sys_user" u WHERE u."id" = ur."user_id";
ALTER TABLE "sys_user_role" ALTER COLUMN "tenant_id" SET NOT NULL,
ALTER COLUMN "id" DROP DEFAULT,
ADD CONSTRAINT "sys_user_role_pkey" PRIMARY KEY ("id");

-- CreateIndex
CREATE INDEX "sys_number_series_branch_id_idx" ON "sys_number_series"("branch_id");

-- CreateIndex
CREATE INDEX "sys_user_device_user_id_idx" ON "sys_user_device"("user_id");

-- CreateIndex
CREATE INDEX "sys_user_role_role_id_idx" ON "sys_user_role"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "sys_user_role_user_id_role_id_key" ON "sys_user_role"("user_id", "role_id");

-- AddForeignKey
ALTER TABLE "sys_number_series" ADD CONSTRAINT "sys_number_series_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data: audit rows are append-only, so their "last change" is their creation, by the acting user.
UPDATE "sys_audit_log" SET "created_by" = "user_id", "updated_by" = "user_id", "updated_at" = "created_at";

-- Enumerations are text with a check constraint; the values live in packages/shared (statuses.ts).
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_type_check" CHECK ("type" IN ('CUSTOMER', 'VENDOR', 'BOTH'));
ALTER TABLE "mst_ledger" ADD CONSTRAINT "mst_ledger_group_check" CHECK ("group" IN ('ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'));
