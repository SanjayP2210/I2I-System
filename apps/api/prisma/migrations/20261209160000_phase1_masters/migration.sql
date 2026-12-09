-- CreateTable
CREATE TABLE "mst_country" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_country_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_state" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gst_state_code" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_city" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "state_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "std_code" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_city_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_currency" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "rate_to_inr" DECIMAL(18,4),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_currency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_payment_term" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "advance_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "balance_pct" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "trigger" TEXT NOT NULL,
    "days" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_payment_term_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_uom" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_uom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_tax" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rate" DECIMAL(7,4) NOT NULL,
    "cgst_rate" DECIMAL(7,4) NOT NULL,
    "sgst_rate" DECIMAL(7,4) NOT NULL,
    "igst_rate" DECIMAL(7,4) NOT NULL,
    "effective_from" DATE,
    "effective_to" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_tax_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_hsn" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "is_service" BOOLEAN NOT NULL DEFAULT false,
    "tax_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_hsn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_godown" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_godown_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mst_machine" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "warranty_months" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_machine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mst_country_tenant_id_code_key" ON "mst_country"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "mst_state_country_id_idx" ON "mst_state"("country_id");

-- CreateIndex
CREATE UNIQUE INDEX "mst_state_tenant_id_code_key" ON "mst_state"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mst_state_tenant_id_gst_state_code_key" ON "mst_state"("tenant_id", "gst_state_code");

-- CreateIndex
CREATE INDEX "mst_city_state_id_idx" ON "mst_city"("state_id");

-- CreateIndex
CREATE UNIQUE INDEX "mst_city_tenant_id_state_id_name_key" ON "mst_city"("tenant_id", "state_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "mst_currency_tenant_id_code_key" ON "mst_currency"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mst_payment_term_tenant_id_code_key" ON "mst_payment_term"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mst_uom_tenant_id_code_key" ON "mst_uom"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mst_tax_tenant_id_code_key" ON "mst_tax"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "mst_hsn_tax_id_idx" ON "mst_hsn"("tax_id");

-- CreateIndex
CREATE UNIQUE INDEX "mst_hsn_tenant_id_code_key" ON "mst_hsn"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "mst_godown_branch_id_idx" ON "mst_godown"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "mst_godown_tenant_id_code_key" ON "mst_godown"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mst_machine_tenant_id_model_key" ON "mst_machine"("tenant_id", "model");

-- AddForeignKey
ALTER TABLE "mst_state" ADD CONSTRAINT "mst_state_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "mst_country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_city" ADD CONSTRAINT "mst_city_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "mst_state"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_hsn" ADD CONSTRAINT "mst_hsn_tax_id_fkey" FOREIGN KEY ("tax_id") REFERENCES "mst_tax"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_godown" ADD CONSTRAINT "mst_godown_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "sys_branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------------------------
-- Rules the database enforces (values from packages/shared).
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "mst_state" ADD CONSTRAINT "mst_state_gst_state_code_check" CHECK ("gst_state_code" IS NULL OR "gst_state_code" ~ '^[0-9]{2}$');
ALTER TABLE "mst_payment_term" ADD CONSTRAINT "mst_payment_term_trigger_check" CHECK ("trigger" IN ('ORDER', 'DISPATCH', 'DELIVERY', 'INVOICE'));
ALTER TABLE "mst_payment_term" ADD CONSTRAINT "mst_payment_term_split_check" CHECK ("advance_pct" >= 0 AND "balance_pct" >= 0 AND "advance_pct" + "balance_pct" = 100 AND "days" >= 0);
ALTER TABLE "mst_tax" ADD CONSTRAINT "mst_tax_split_check" CHECK ("rate" >= 0 AND "rate" <= 100 AND "igst_rate" = "rate" AND "cgst_rate" = "sgst_rate" AND "cgst_rate" + "sgst_rate" = "igst_rate");
ALTER TABLE "mst_hsn" ADD CONSTRAINT "mst_hsn_code_check" CHECK ("code" ~ '^[0-9]{4}([0-9]{2}){0,2}$');
ALTER TABLE "mst_currency" ADD CONSTRAINT "mst_currency_rate_check" CHECK ("rate_to_inr" IS NULL OR "rate_to_inr" > 0);
ALTER TABLE "mst_machine" ADD CONSTRAINT "mst_machine_warranty_check" CHECK ("warranty_months" IS NULL OR "warranty_months" >= 0);

-- ---------------------------------------------------------------------------------------------------------------
-- Standard data for every company that already exists (new companies: provisionStandardData). Generated from
-- packages/shared standard-data.ts on 2026-12-09.
-- ---------------------------------------------------------------------------------------------------------------
INSERT INTO "mst_country" ("id", "tenant_id", "code", "name")
SELECT gen_random_uuid(), t."id", 'IN', 'India' FROM "sys_tenant" t;

INSERT INTO "mst_state" ("id", "tenant_id", "country_id", "code", "name", "gst_state_code")
SELECT gen_random_uuid(), c."tenant_id", c."id", v."code", v."name", v."gst"
FROM "mst_country" c CROSS JOIN (VALUES
  ('JK', 'Jammu and Kashmir', '01'), ('HP', 'Himachal Pradesh', '02'),
  ('PB', 'Punjab', '03'), ('CH', 'Chandigarh', '04'),
  ('UK', 'Uttarakhand', '05'), ('HR', 'Haryana', '06'),
  ('DL', 'Delhi', '07'), ('RJ', 'Rajasthan', '08'),
  ('UP', 'Uttar Pradesh', '09'), ('BR', 'Bihar', '10'),
  ('SK', 'Sikkim', '11'), ('AR', 'Arunachal Pradesh', '12'),
  ('NL', 'Nagaland', '13'), ('MN', 'Manipur', '14'),
  ('MZ', 'Mizoram', '15'), ('TR', 'Tripura', '16'),
  ('ML', 'Meghalaya', '17'), ('AS', 'Assam', '18'),
  ('WB', 'West Bengal', '19'), ('JH', 'Jharkhand', '20'),
  ('OD', 'Odisha', '21'), ('CG', 'Chhattisgarh', '22'),
  ('MP', 'Madhya Pradesh', '23'), ('GJ', 'Gujarat', '24'),
  ('DH', 'Dadra and Nagar Haveli and Daman and Diu', '26'), ('MH', 'Maharashtra', '27'),
  ('KA', 'Karnataka', '29'), ('GA', 'Goa', '30'),
  ('LD', 'Lakshadweep', '31'), ('KL', 'Kerala', '32'),
  ('TN', 'Tamil Nadu', '33'), ('PY', 'Puducherry', '34'),
  ('AN', 'Andaman and Nicobar Islands', '35'), ('TS', 'Telangana', '36'),
  ('AP', 'Andhra Pradesh', '37'), ('LA', 'Ladakh', '38'),
  ('OT', 'Other Territory', '97')
) AS v("code", "name", "gst")
WHERE c."code" = 'IN';

INSERT INTO "mst_currency" ("id", "tenant_id", "code", "name", "symbol", "rate_to_inr")
SELECT gen_random_uuid(), t."id", v."code", v."name", v."symbol", CASE WHEN v."code" = 'INR' THEN 1 END
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('INR', 'Indian Rupee', '₹'), ('USD', 'US Dollar', '$'),
  ('EUR', 'Euro', '€'), ('GBP', 'Pound Sterling', '£'),
  ('AED', 'UAE Dirham', 'AED'), ('JPY', 'Japanese Yen', '¥'),
  ('CNY', 'Chinese Yuan', 'CN¥'), ('SGD', 'Singapore Dollar', 'S$')
) AS v("code", "name", "symbol");

INSERT INTO "mst_uom" ("id", "tenant_id", "code", "name")
SELECT gen_random_uuid(), t."id", v."code", v."name"
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('NOS', 'Numbers'), ('PCS', 'Pieces'), ('SET', 'Sets'),
  ('PRS', 'Pairs'), ('DOZ', 'Dozens'), ('UNT', 'Units'),
  ('KGS', 'Kilograms'), ('GMS', 'Grams'), ('MTS', 'Metric tonnes'),
  ('LTR', 'Litres'), ('MLT', 'Millilitres'), ('MTR', 'Metres'),
  ('CMS', 'Centimetres'), ('SQM', 'Square metres'), ('CBM', 'Cubic metres'),
  ('BOX', 'Boxes'), ('ROL', 'Rolls'), ('OTH', 'Others')
) AS v("code", "name");

INSERT INTO "mst_tax" ("id", "tenant_id", "code", "name", "rate", "cgst_rate", "sgst_rate", "igst_rate", "effective_from", "effective_to", "is_active")
SELECT gen_random_uuid(), t."id", v."code", v."name", v."rate"::numeric, v."cgst"::numeric, v."sgst"::numeric, v."igst"::numeric, v."from"::date, v."to"::date, v."active"
FROM "sys_tenant" t CROSS JOIN (VALUES
  ('GST0', 'Nil rated (0%)', '0', '0', '0', '0', NULL, NULL, true),
  ('GST0.25', 'GST 0.25%', '0.25', '0.125', '0.125', '0.25', NULL, NULL, true),
  ('GST3', 'GST 3%', '3', '1.5', '1.5', '3', NULL, NULL, true),
  ('GST5', 'GST 5%', '5', '2.5', '2.5', '5', NULL, NULL, true),
  ('GST18', 'GST 18%', '18', '9', '9', '18', NULL, NULL, true),
  ('GST40', 'GST 40%', '40', '20', '20', '40', '2025-09-22', NULL, true),
  ('GST12', 'GST 12% (retired)', '12', '6', '6', '12', NULL, '2025-09-21', false),
  ('GST28', 'GST 28% (retired)', '28', '14', '14', '28', NULL, '2025-09-21', false)
) AS v("code", "name", "rate", "cgst", "sgst", "igst", "from", "to", "active");

-- admin-grant:begin
-- New permission keys go to every company's admin role (05_ROLES_PERMISSIONS).
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('mst.geography.view'), ('mst.geography.create'), ('mst.geography.edit'), ('mst.geography.approve'),
  ('mst.geography.export'), ('mst.geography.print'), ('mst.currency.view'), ('mst.currency.create'),
  ('mst.currency.edit'), ('mst.currency.approve'), ('mst.currency.export'), ('mst.currency.print'),
  ('mst.payment_term.view'), ('mst.payment_term.create'), ('mst.payment_term.edit'), ('mst.payment_term.approve'),
  ('mst.payment_term.export'), ('mst.payment_term.print'), ('mst.uom.view'), ('mst.uom.create'),
  ('mst.uom.edit'), ('mst.uom.approve'), ('mst.uom.export'), ('mst.uom.print'),
  ('mst.tax.view'), ('mst.tax.create'), ('mst.tax.edit'), ('mst.tax.approve'),
  ('mst.tax.export'), ('mst.tax.print'), ('mst.hsn.view'), ('mst.hsn.create'),
  ('mst.hsn.edit'), ('mst.hsn.approve'), ('mst.hsn.export'), ('mst.hsn.print'),
  ('mst.godown.view'), ('mst.godown.create'), ('mst.godown.edit'), ('mst.godown.approve'),
  ('mst.godown.export'), ('mst.godown.print'), ('mst.machine.view'), ('mst.machine.create'),
  ('mst.machine.edit'), ('mst.machine.approve'), ('mst.machine.export'), ('mst.machine.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- Seeded roles that pick from these masters in their own forms get the starting rights the defaults give them
-- (roles.ts SCREEN_ROLES and LOOKUP_ROLES), e.g. Design views units and GST rates for the Item form.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", g."permission"
FROM "sys_role" r JOIN (VALUES
  ('sales', 'mst.geography.view'), ('sales', 'mst.currency.view'), ('sales', 'mst.payment_term.view'),
  ('sales', 'mst.uom.view'), ('sales', 'mst.tax.view'), ('sales', 'mst.hsn.view'),
  ('sales', 'mst.machine.view'), ('sales', 'mst.machine.create'), ('sales', 'mst.machine.edit'),
  ('sales', 'mst.machine.export'), ('sales', 'mst.machine.print'), ('order_control', 'mst.machine.view'),
  ('design', 'mst.uom.view'), ('design', 'mst.uom.create'), ('design', 'mst.uom.edit'),
  ('design', 'mst.uom.export'), ('design', 'mst.uom.print'), ('design', 'mst.tax.view'),
  ('design', 'mst.hsn.view'), ('design', 'mst.hsn.create'), ('design', 'mst.hsn.edit'),
  ('design', 'mst.hsn.export'), ('design', 'mst.hsn.print'), ('production', 'mst.uom.view'),
  ('production', 'mst.godown.view'), ('production', 'mst.machine.view'), ('purchase', 'mst.geography.view'),
  ('purchase', 'mst.currency.view'), ('purchase', 'mst.payment_term.view'), ('purchase', 'mst.uom.view'),
  ('purchase', 'mst.uom.create'), ('purchase', 'mst.uom.edit'), ('purchase', 'mst.uom.export'),
  ('purchase', 'mst.uom.print'), ('purchase', 'mst.tax.view'), ('purchase', 'mst.hsn.view'),
  ('purchase', 'mst.godown.view'), ('stores', 'mst.uom.view'), ('stores', 'mst.uom.create'),
  ('stores', 'mst.uom.edit'), ('stores', 'mst.uom.export'), ('stores', 'mst.uom.print'),
  ('stores', 'mst.tax.view'), ('stores', 'mst.hsn.view'), ('stores', 'mst.godown.view'),
  ('stores', 'mst.godown.create'), ('stores', 'mst.godown.edit'), ('stores', 'mst.godown.export'),
  ('stores', 'mst.godown.print'), ('quality', 'mst.uom.view'), ('quality', 'mst.godown.view'),
  ('billing', 'mst.uom.view'), ('billing', 'mst.tax.view'), ('billing', 'mst.hsn.view'),
  ('billing', 'mst.machine.view'), ('accounts', 'mst.geography.view'), ('accounts', 'mst.currency.view'),
  ('accounts', 'mst.currency.create'), ('accounts', 'mst.currency.edit'), ('accounts', 'mst.currency.export'),
  ('accounts', 'mst.currency.print'), ('accounts', 'mst.payment_term.view'), ('accounts', 'mst.payment_term.create'),
  ('accounts', 'mst.payment_term.edit'), ('accounts', 'mst.payment_term.export'), ('accounts', 'mst.payment_term.print'),
  ('accounts', 'mst.tax.view'), ('accounts', 'mst.tax.create'), ('accounts', 'mst.tax.edit'),
  ('accounts', 'mst.tax.export'), ('accounts', 'mst.tax.print'), ('accounts', 'mst.hsn.view'),
  ('accounts', 'mst.hsn.create'), ('accounts', 'mst.hsn.edit'), ('accounts', 'mst.hsn.export'),
  ('accounts', 'mst.hsn.print'), ('service', 'mst.machine.view'), ('service', 'mst.machine.create'),
  ('service', 'mst.machine.edit'), ('service', 'mst.machine.export'), ('service', 'mst.machine.print')
) AS g("key", "permission") ON g."key" = r."key"
ON CONFLICT ("role_id", "permission") DO NOTHING;
