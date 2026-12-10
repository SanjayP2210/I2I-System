-- Phase 1 close-out: sign-in rate limit on users, and saved filters on lists.

-- Failed sign-ins in a row and the lock they caused (settings loginMaxFailures, loginLockMinutes).
ALTER TABLE "sys_user" ADD COLUMN "failed_logins" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "sys_user" ADD COLUMN "locked_until" TIMESTAMP(3);
ALTER TABLE "sys_user" ADD CONSTRAINT "sys_user_failed_logins_check" CHECK ("failed_logins" >= 0);

-- Saved filters (13_UX_GUIDELINES): each user's own named filters per list.
CREATE TABLE "sys_saved_filter" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "list_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "params" JSONB NOT NULL DEFAULT '{}',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "sys_saved_filter_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sys_saved_filter_tenant_id_user_id_list_key_name_key" ON "sys_saved_filter"("tenant_id", "user_id", "list_key", "name");
CREATE INDEX "sys_saved_filter_user_id_idx" ON "sys_saved_filter"("user_id");
ALTER TABLE "sys_saved_filter" ADD CONSTRAINT "sys_saved_filter_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sys_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- No new permission keys: export uses each master's existing Export key (already granted to Admin), saved filters
-- its View key, and the password and sign-in limits are Settings (sys.setting.edit).
