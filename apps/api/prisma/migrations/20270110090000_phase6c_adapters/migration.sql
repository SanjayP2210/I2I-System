-- Phase 6c: the SMTP password store, and the GSP's answer and the dead letter on the e-invoice log.

-- AlterTable
ALTER TABLE "int_einvoice_log" ADD COLUMN     "dead_lettered_at" TIMESTAMP(3),
ADD COLUMN     "error_code" TEXT,
ADD COLUMN     "http_status" INTEGER;

-- CreateTable
CREATE TABLE "int_email_credential" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "secret_enc" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "int_email_credential_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "int_email_credential_tenant_id_key" ON "int_email_credential"("tenant_id");

