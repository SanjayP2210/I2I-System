-- Phase 6d: scheduled jobs: the company's switches and limits, the run log, the job a message came from, permissions.

-- AlterTable
ALTER TABLE "com_message" ADD COLUMN     "job_key" TEXT,
ADD COLUMN     "job_run_id" UUID;

-- CreateTable
CREATE TABLE "sys_job_setting" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "job" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "run_at_hour" INTEGER NOT NULL DEFAULT 8,
    "params" JSONB NOT NULL DEFAULT '{}',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sys_job_setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_job_run" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "job" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "run_date" DATE NOT NULL,
    "schedule_key" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "found" INTEGER NOT NULL DEFAULT 0,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "skipped_recent" INTEGER NOT NULL DEFAULT 0,
    "skipped_no_address" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "requested_by" UUID,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sys_job_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sys_job_setting_tenant_id_job_key" ON "sys_job_setting"("tenant_id", "job");

-- CreateIndex
CREATE INDEX "sys_job_run_tenant_id_job_created_at_idx" ON "sys_job_run"("tenant_id", "job", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sys_job_run_tenant_id_schedule_key_key" ON "sys_job_run"("tenant_id", "schedule_key");

-- CreateIndex
CREATE INDEX "com_message_job_run_id_idx" ON "com_message"("job_run_id");

-- CreateIndex
CREATE INDEX "com_message_tenant_id_job_key_created_at_idx" ON "com_message"("tenant_id", "job_key", "created_at");

-- AddForeignKey
ALTER TABLE "com_message" ADD CONSTRAINT "com_message_job_run_id_fkey" FOREIGN KEY ("job_run_id") REFERENCES "sys_job_run"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------- checks
ALTER TABLE "sys_job_setting" ADD CONSTRAINT "sys_job_setting_job_check" CHECK ("job" IN ('RECEIVABLE_REMINDERS', 'APPROVAL_REMINDERS', 'MIN_STOCK_ALERTS', 'WARRANTY_EXPIRY', 'DAILY_DIGEST'));
ALTER TABLE "sys_job_setting" ADD CONSTRAINT "sys_job_setting_hour_check" CHECK ("run_at_hour" BETWEEN 0 AND 23);
ALTER TABLE "sys_job_run" ADD CONSTRAINT "sys_job_run_job_check" CHECK ("job" IN ('RECEIVABLE_REMINDERS', 'APPROVAL_REMINDERS', 'MIN_STOCK_ALERTS', 'WARRANTY_EXPIRY', 'DAILY_DIGEST'));
ALTER TABLE "sys_job_run" ADD CONSTRAINT "sys_job_run_trigger_check" CHECK ("trigger" IN ('SCHEDULE', 'MANUAL') AND (("trigger" = 'SCHEDULE') = ("schedule_key" IS NOT NULL)));
ALTER TABLE "sys_job_run" ADD CONSTRAINT "sys_job_run_status_check" CHECK ("status" IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED', 'SKIPPED'));

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key).
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('sys.scheduled_job.view'), ('sys.scheduled_job.create'), ('sys.scheduled_job.edit')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end
