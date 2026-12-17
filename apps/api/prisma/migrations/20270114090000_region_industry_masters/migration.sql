-- Region and Industry of a party become two small masters to pick from (written by hand: the data moves before the old columns go).

-- 1. The masters. A name is unique in its company whatever its case (names are stored with single spaces).
CREATE TABLE "mst_region" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_region_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "mst_industry" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_industry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "mst_region_tenant_id_name_key" ON "mst_region"("tenant_id", "name");
CREATE UNIQUE INDEX "mst_industry_tenant_id_name_key" ON "mst_industry"("tenant_id", "name");
CREATE UNIQUE INDEX "mst_region_name_key" ON "mst_region"("tenant_id", lower("name"));
CREATE UNIQUE INDEX "mst_industry_name_key" ON "mst_industry"("tenant_id", lower("name"));

ALTER TABLE "mst_party" ADD COLUMN "region_id" UUID, ADD COLUMN "industry_id" UUID;

-- 2. Standard lists for every company (STANDARD_REGIONS and STANDARD_INDUSTRIES; new companies get them from provisionStandardData).
INSERT INTO "mst_region" ("id", "tenant_id", "name")
SELECT gen_random_uuid(), t."id", n."name"
FROM "sys_tenant" t CROSS JOIN (VALUES
  -- regions:begin
  ('Jammu and Kashmir'), ('Himachal Pradesh'), ('Punjab'), ('Chandigarh'), ('Uttarakhand'), ('Haryana'), ('Delhi'), ('Rajasthan'), ('Uttar Pradesh'),
  ('Bihar'), ('Sikkim'), ('Arunachal Pradesh'), ('Nagaland'), ('Manipur'), ('Mizoram'), ('Tripura'), ('Meghalaya'), ('Assam'), ('West Bengal'),
  ('Jharkhand'), ('Odisha'), ('Chhattisgarh'), ('Madhya Pradesh'), ('Gujarat'), ('Dadra and Nagar Haveli and Daman and Diu'), ('Maharashtra'),
  ('Karnataka'), ('Goa'), ('Lakshadweep'), ('Kerala'), ('Tamil Nadu'), ('Puducherry'), ('Andaman and Nicobar Islands'), ('Telangana'),
  ('Andhra Pradesh'), ('Ladakh')
  -- regions:end
) AS n("name");
INSERT INTO "mst_industry" ("id", "tenant_id", "name")
SELECT gen_random_uuid(), t."id", n."name"
FROM "sys_tenant" t CROSS JOIN (VALUES
  -- industries:begin
  ('Agriculture'), ('Automotive'), ('Chemicals'), ('Construction'), ('Electrical and electronics'), ('Energy'), ('Engineering'), ('Food and beverages'),
  ('Healthcare'), ('Metals'), ('Packaging'), ('Paper'), ('Pharmaceuticals'), ('Plastics and rubber'), ('Textiles'), ('Trading'), ('Other')
  -- industries:end
) AS n("name");

-- 3. The free text of the parties. Spaces are tidied first (a no-break space from Excel counts as a space; blank is none).
UPDATE "mst_party" SET
  "region" = nullif(btrim(regexp_replace("region", '[\s\u00A0]+', ' ', 'g')), ''),
  "industry" = nullif(btrim(regexp_replace("industry", '[\s\u00A0]+', ' ', 'g')), '')
WHERE "region" IS NOT NULL OR "industry" IS NOT NULL;

-- Values of a company that differ only in case are one row: the standard name when there is one, else the spelling most parties use.
INSERT INTO "mst_region" ("id", "tenant_id", "name")
SELECT gen_random_uuid(), v."tenant_id", v."name"
FROM (
  SELECT DISTINCT ON ("tenant_id", lower("region")) "tenant_id", "region" AS "name"
  FROM "mst_party" WHERE "region" IS NOT NULL
  GROUP BY "tenant_id", "region"
  ORDER BY "tenant_id", lower("region"), count(*) DESC, min("created_at"), "region"
) v
ON CONFLICT DO NOTHING;
INSERT INTO "mst_industry" ("id", "tenant_id", "name")
SELECT gen_random_uuid(), v."tenant_id", v."name"
FROM (
  SELECT DISTINCT ON ("tenant_id", lower("industry")) "tenant_id", "industry" AS "name"
  FROM "mst_party" WHERE "industry" IS NOT NULL
  GROUP BY "tenant_id", "industry"
  ORDER BY "tenant_id", lower("industry"), count(*) DESC, min("created_at"), "industry"
) v
ON CONFLICT DO NOTHING;

UPDATE "mst_party" p SET "region_id" = r."id" FROM "mst_region" r WHERE r."tenant_id" = p."tenant_id" AND lower(r."name") = lower(p."region");
UPDATE "mst_party" p SET "industry_id" = i."id" FROM "mst_industry" i WHERE i."tenant_id" = p."tenant_id" AND lower(i."name") = lower(p."industry");

-- Nothing may be lost: the text goes only when every value has its row.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "mst_party" WHERE ("region" IS NOT NULL AND "region_id" IS NULL) OR ("industry" IS NOT NULL AND "industry_id" IS NULL)) THEN
    RAISE EXCEPTION 'A region or industry of a party was not moved to its master';
  END IF;
END $$;
ALTER TABLE "mst_party" DROP COLUMN "region", DROP COLUMN "industry";

CREATE INDEX "mst_party_region_id_idx" ON "mst_party"("region_id");
CREATE INDEX "mst_party_industry_id_idx" ON "mst_party"("industry_id");
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "mst_region"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_industry_id_fkey" FOREIGN KEY ("industry_id") REFERENCES "mst_industry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key).
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('mst.region.view'), ('mst.region.create'), ('mst.region.edit'), ('mst.region.export'), ('mst.region.print'),
  ('mst.industry.view'), ('mst.industry.create'), ('mst.industry.edit'), ('mst.industry.export'), ('mst.industry.print')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- View only, to pick from the lists: the seeded roles that get it in a new company (defaultRolePermissions; only roles never saved in
-- Role Master), and every role that enters or edits parties, which could type both values until now.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('mst.region.view'), ('mst.industry.view')) AS k("permission")
WHERE (r."key" IN ('sales', 'accounts', 'purchase') AND r."row_version" = 1)
   OR EXISTS (SELECT 1 FROM "sys_role_permission" p WHERE p."role_id" = r."id" AND p."permission" IN ('mst.party.create', 'mst.party.edit'))
ON CONFLICT ("role_id", "permission") DO NOTHING;
