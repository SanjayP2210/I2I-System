-- Phase 6b: the company's print profile (letterhead, bank details, logo) for printed documents and reports.

-- CreateTable
CREATE TABLE "sys_print_profile" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "logo" BYTEA,
    "logo_type" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sys_print_profile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sys_print_profile_tenant_id_key" ON "sys_print_profile"("tenant_id");


ALTER TABLE "sys_print_profile" ADD CONSTRAINT "sys_print_profile_logo_check" CHECK (("logo" IS NULL) = ("logo_type" IS NULL) AND ("logo_type" IS NULL OR "logo_type" IN ('image/png', 'image/jpeg')) AND ("logo" IS NULL OR octet_length("logo") <= 307200));
