-- AlterTable
ALTER TABLE "mst_item" ADD COLUMN     "warranty_months" INTEGER;

-- AlterTable
ALTER TABLE "dis_dispatch_serial" ADD COLUMN     "warranty_end" DATE,
ADD COLUMN     "warranty_start" DATE;

-- CreateTable
CREATE TABLE "ser_service_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "fy_code" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "serial_id" UUID,
    "invoice_id" UUID,
    "warranty_status" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "warranty_end" DATE,
    "service_type" TEXT NOT NULL,
    "service_nature" TEXT NOT NULL,
    "complaint" TEXT NOT NULL,
    "complaint_by" TEXT,
    "complaint_mobile" TEXT,
    "service_by_id" UUID NOT NULL,
    "request_by_id" UUID NOT NULL,
    "per_day_charges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "lump_sum" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "travel_charges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "boarding_charges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estimated_charges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "closing_remarks" TEXT,
    "closed_on" DATE,
    "closed_by" UUID,
    "status" TEXT NOT NULL DEFAULT 'DR',
    "reason" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "entered_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "approval_step" INTEGER,
    "approver_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "auth_by" UUID,
    "auth_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ser_service_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ser_service_request_visit" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ser_service_request_visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ser_service_request_team" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ser_service_request_team_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ser_service_request_tenant_id_branch_id_fy_code_status_idx" ON "ser_service_request"("tenant_id", "branch_id", "fy_code", "status");

-- CreateIndex
CREATE INDEX "ser_service_request_branch_id_idx" ON "ser_service_request"("branch_id");

-- CreateIndex
CREATE INDEX "ser_service_request_party_id_idx" ON "ser_service_request"("party_id");

-- CreateIndex
CREATE INDEX "ser_service_request_item_id_idx" ON "ser_service_request"("item_id");

-- CreateIndex
CREATE INDEX "ser_service_request_serial_id_idx" ON "ser_service_request"("serial_id");

-- CreateIndex
CREATE INDEX "ser_service_request_invoice_id_idx" ON "ser_service_request"("invoice_id");

-- CreateIndex
CREATE INDEX "ser_service_request_service_by_id_idx" ON "ser_service_request"("service_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_service_request_tenant_id_branch_id_doc_no_key" ON "ser_service_request"("tenant_id", "branch_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "ser_service_request_visit_doc_id_seq_key" ON "ser_service_request_visit"("doc_id", "seq");

-- CreateIndex
CREATE INDEX "ser_service_request_team_user_id_idx" ON "ser_service_request_team"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ser_service_request_team_doc_id_user_id_key" ON "ser_service_request_team"("doc_id", "user_id");

-- AddForeignKey
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "mst_party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "mst_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "dis_dispatch_serial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "dis_invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_service_request_visit" ADD CONSTRAINT "ser_service_request_visit_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "ser_service_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ser_service_request_team" ADD CONSTRAINT "ser_service_request_team_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "ser_service_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Checks (values in packages/shared service.ts)
ALTER TABLE "mst_item" ADD CONSTRAINT "mst_item_warranty_months_check" CHECK ("warranty_months" IS NULL OR ("warranty_months" >= 0 AND "warranty_months" <= 240));
ALTER TABLE "dis_dispatch_serial" ADD CONSTRAINT "dis_dispatch_serial_warranty_check" CHECK (
  ("warranty_start" IS NULL AND "warranty_end" IS NULL) OR ("warranty_start" IS NOT NULL AND ("warranty_end" IS NULL OR "warranty_end" >= "warranty_start"))
);
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_status_check" CHECK ("status" IN ('DR', 'SB', 'AS', 'CL', 'RJ', 'CN'));
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_type_check" CHECK ("service_type" IN ('CHARGEABLE', 'NON_CHARGEABLE', 'ONLINE'));
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_nature_check" CHECK ("service_nature" IN ('BREAKDOWN', 'INSTALLATION', 'PREVENTIVE', 'TRAINING', 'OTHER'));
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_warranty_check" CHECK ("warranty_status" IN ('IN_WARRANTY', 'OUT_OF_WARRANTY', 'UNKNOWN'));
-- No negative charges; a non-chargeable request carries none.
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_charges_check" CHECK (
  "per_day_charges" >= 0 AND "lump_sum" >= 0 AND "travel_charges" >= 0 AND "boarding_charges" >= 0 AND "estimated_charges" >= 0
  AND ("service_type" <> 'NON_CHARGEABLE' OR ("per_day_charges" = 0 AND "lump_sum" = 0 AND "travel_charges" = 0 AND "boarding_charges" = 0))
);
-- A closed request has its closing remarks and date; maker-checker: the approver is not the entry user.
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_closed_check" CHECK ("status" <> 'CL' OR ("closed_on" IS NOT NULL AND "closing_remarks" IS NOT NULL));
ALTER TABLE "ser_service_request" ADD CONSTRAINT "ser_service_request_maker_checker_check" CHECK ("auth_by" IS NULL OR "entered_by" IS NULL OR "auth_by" <> "entered_by");
ALTER TABLE "ser_service_request_visit" ADD CONSTRAINT "ser_service_request_visit_check" CHECK ("status" IN ('ASSIGNED', 'DONE') AND "to_date" >= "from_date");

-- Warranty of serials already on issued invoices: from the invoice date, for the item's months or the company's
-- default (12 when the company never set one), last day = start + months - 1 day (warrantyEnd in packages/shared).
UPDATE "dis_dispatch_serial" s
SET "warranty_start" = w."doc_date",
    "warranty_end" = CASE WHEN w."months" > 0 THEN (w."doc_date" + make_interval(months => w."months") - INTERVAL '1 day')::date END
FROM (
  SELECT s2."id", i."doc_date", COALESCE(it."warranty_months", (t."settings"->>'defaultWarrantyMonths')::int, 12) AS "months"
  FROM "dis_dispatch_serial" s2
  JOIN "dis_invoice_line" l ON l."id" = s2."invoice_line_id"
  JOIN "dis_invoice" i ON i."id" = l."doc_id" AND i."status" = 'AU'
  JOIN "mst_item" it ON it."id" = s2."item_id"
  JOIN "sys_tenant" t ON t."id" = s2."tenant_id"
  WHERE s2."status" = 'LIVE'
) w
WHERE s."id" = w."id";

-- admin-grant:begin
-- New keys ser.warranty.*; ser.service_request.* is in the catalog since role_keys_and_catalog and is re-asserted here
-- for every company's admin role now that the screen is built (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('ser.warranty.view'), ('ser.warranty.export'), ('ser.warranty.print'),
  ('ser.service_request.view'), ('ser.service_request.create'), ('ser.service_request.edit'), ('ser.service_request.approve'), ('ser.service_request.cancel'),
  ('ser.service_request.export'), ('ser.service_request.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles start as a new company's do (defaultRolePermissions), only roles never saved in Role Master: Service
-- works service requests and the Warranty Register and picks the customer and product; Sales reads the register.
-- Approve and cancel are control actions an admin grants in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r JOIN (VALUES
  ('service', 'ser.service_request.view'), ('service', 'ser.service_request.create'), ('service', 'ser.service_request.edit'),
  ('service', 'ser.service_request.export'), ('service', 'ser.service_request.print'),
  ('service', 'ser.warranty.view'), ('service', 'ser.warranty.export'), ('service', 'ser.warranty.print'),
  ('service', 'mst.party.view'), ('service', 'mst.item.view'),
  ('sales', 'ser.warranty.view'), ('sales', 'ser.warranty.export'), ('sales', 'ser.warranty.print')
) AS k("role_key", "permission") ON k."role_key" = r."key"
WHERE r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
