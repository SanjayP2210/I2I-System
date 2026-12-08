-- AlterTable
ALTER TABLE "sys_user_device" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" UUID,
ADD COLUMN     "expires_at" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "row_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "sys_user_device_token_hash_key" ON "sys_user_device"("token_hash");

-- CreateIndex
CREATE INDEX "sys_user_device_tenant_id_user_id_idx" ON "sys_user_device"("tenant_id", "user_id");

