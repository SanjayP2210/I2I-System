-- Registered Devices (05_ROLES_PERMISSIONS "Devices"): the devices each user signs in from.
CREATE TABLE "sys_device" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "user_agent" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "sys_device_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sys_device_status_check" CHECK ("status" IN ('REQUESTED', 'APPROVED', 'BLOCKED'))
);
CREATE INDEX "sys_device_user_id_idx" ON "sys_device"("user_id");
CREATE INDEX "sys_device_tenant_id_status_idx" ON "sys_device"("tenant_id", "status");
CREATE UNIQUE INDEX "sys_device_tenant_id_user_id_device_key_key" ON "sys_device"("tenant_id", "user_id", "device_key");
ALTER TABLE "sys_device" ADD CONSTRAINT "sys_device_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sys_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each session remembers its device, so blocking a device ends its sessions.
ALTER TABLE "sys_user_device" ADD COLUMN "device_id" UUID;
CREATE INDEX "sys_user_device_device_id_idx" ON "sys_user_device"("device_id");
ALTER TABLE "sys_user_device" ADD CONSTRAINT "sys_user_device_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "sys_device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('sys.device.view'), ('sys.device.edit'), ('sys.device.approve')) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end
