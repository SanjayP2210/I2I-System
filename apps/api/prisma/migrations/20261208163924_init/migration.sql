-- CreateTable
CREATE TABLE "sys_tenant" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sys_tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_branch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gstin" TEXT,
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sys_branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_fy" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sys_fy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_user" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "password_hash" TEXT NOT NULL,
    "branch_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sys_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_role" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sys_role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_role_permission" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "approval_limit" DECIMAL(15,2),

    CONSTRAINT "sys_role_permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_role_hidden_field" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "field" TEXT NOT NULL,

    CONSTRAINT "sys_role_hidden_field_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_user_role" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "sys_user_role_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "sys_user_device" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "sys_user_device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_number_series" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_type" TEXT NOT NULL,
    "fy_code" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "next_no" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sys_number_series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sys_audit_log" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sys_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_party" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "gstin" TEXT,
    "pan" TEXT,
    "city" TEXT,
    "state" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "credit_days" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_party_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "uom" TEXT NOT NULL DEFAULT 'NOS',
    "hsn" TEXT,
    "gst_rate" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "sales_rate" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "purchase_rate" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_ledger" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "opening_balance" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "mst_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sys_tenant_code_key" ON "sys_tenant"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sys_branch_tenant_id_code_key" ON "sys_branch"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "sys_fy_tenant_id_code_key" ON "sys_fy"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "sys_user_tenant_id_username_key" ON "sys_user"("tenant_id", "username");

-- CreateIndex
CREATE UNIQUE INDEX "sys_role_tenant_id_name_key" ON "sys_role"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "sys_role_permission_role_id_permission_key" ON "sys_role_permission"("role_id", "permission");

-- CreateIndex
CREATE UNIQUE INDEX "sys_role_hidden_field_role_id_field_key" ON "sys_role_hidden_field"("role_id", "field");

-- CreateIndex
CREATE UNIQUE INDEX "sys_number_series_tenant_id_doc_type_fy_code_key" ON "sys_number_series"("tenant_id", "doc_type", "fy_code");

-- CreateIndex
CREATE INDEX "sys_audit_log_tenant_id_entity_entity_id_idx" ON "sys_audit_log"("tenant_id", "entity", "entity_id");

-- CreateIndex
CREATE INDEX "mst_party_tenant_id_name_idx" ON "mst_party"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "mst_party_tenant_id_code_key" ON "mst_party"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "mst_item_tenant_id_name_idx" ON "mst_item"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "mst_item_tenant_id_code_key" ON "mst_item"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mst_ledger_tenant_id_code_key" ON "mst_ledger"("tenant_id", "code");

-- AddForeignKey
ALTER TABLE "sys_branch" ADD CONSTRAINT "sys_branch_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "sys_tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sys_role_permission" ADD CONSTRAINT "sys_role_permission_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "sys_role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sys_role_hidden_field" ADD CONSTRAINT "sys_role_hidden_field_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "sys_role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sys_user_role" ADD CONSTRAINT "sys_user_role_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sys_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sys_user_role" ADD CONSTRAINT "sys_user_role_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "sys_role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sys_user_device" ADD CONSTRAINT "sys_user_device_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sys_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
