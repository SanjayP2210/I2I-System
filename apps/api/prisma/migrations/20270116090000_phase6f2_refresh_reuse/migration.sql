-- 6f2: the hashes of a session's retired refresh tokens. A retired token used again means it was copied: the session ends.
-- CreateTable
CREATE TABLE "sys_user_device_old_token" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "retired_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sys_user_device_old_token_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sys_user_device_old_token_token_hash_key" ON "sys_user_device_old_token"("token_hash");

-- CreateIndex
CREATE INDEX "sys_user_device_old_token_session_id_idx" ON "sys_user_device_old_token"("session_id");

-- CreateIndex
CREATE INDEX "sys_user_device_old_token_tenant_id_idx" ON "sys_user_device_old_token"("tenant_id");

-- AddForeignKey
ALTER TABLE "sys_user_device_old_token" ADD CONSTRAINT "sys_user_device_old_token_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sys_user_device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
