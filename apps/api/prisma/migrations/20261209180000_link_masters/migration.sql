-- Link item, party and branch to the Phase 1 masters (written by hand: the data moves before old columns go).

-- 1. New columns.
ALTER TABLE "mst_item" ADD COLUMN "uom_id" UUID, ADD COLUMN "hsn_id" UUID;
ALTER TABLE "mst_party" ADD COLUMN "city_id" UUID, ADD COLUMN "state_id" UUID, ADD COLUMN "payment_term_id" UUID;
ALTER TABLE "sys_branch" ADD COLUMN "state_id" UUID;

-- 2. Items: every unit an item uses becomes (or already is) a unit of its company.
INSERT INTO "mst_uom" ("id", "tenant_id", "code", "name")
SELECT gen_random_uuid(), i."tenant_id", upper(trim(i."uom")), upper(trim(i."uom"))
FROM (SELECT DISTINCT "tenant_id", "uom" FROM "mst_item" WHERE coalesce(trim("uom"), '') <> '') i
ON CONFLICT ("tenant_id", "code") DO NOTHING;
UPDATE "mst_item" i SET "uom_id" = u."id" FROM "mst_uom" u WHERE u."tenant_id" = i."tenant_id" AND u."code" = upper(trim(coalesce(nullif(trim(i."uom"), ''), 'NOS')));
-- An item with no unit at all takes NOS (seeded for every company).
UPDATE "mst_item" i SET "uom_id" = u."id" FROM "mst_uom" u WHERE i."uom_id" IS NULL AND u."tenant_id" = i."tenant_id" AND u."code" = 'NOS';

-- Items: every well-formed HSN/SAC code becomes an HSN master row with the GST rate the item had (the active slab
-- of that rate if there is one, else any slab of that rate). Codes whose rate matches no slab stay unlinked.
INSERT INTO "mst_hsn" ("id", "tenant_id", "code", "description", "is_service", "tax_id")
SELECT gen_random_uuid(), h."tenant_id", h."code", 'From the item master', h."code" ~ '^99[0-9]{4}$',
  (SELECT x."id" FROM "mst_tax" x WHERE x."tenant_id" = h."tenant_id" AND x."rate" = h."rate" ORDER BY x."is_active" DESC LIMIT 1)
FROM (
  SELECT "tenant_id", trim("hsn") AS "code", max("gst_rate") AS "rate"
  FROM "mst_item" WHERE trim(coalesce("hsn", '')) ~ '^[0-9]{4}([0-9]{2}){0,2}$'
  GROUP BY "tenant_id", trim("hsn")
) h
WHERE EXISTS (SELECT 1 FROM "mst_tax" x WHERE x."tenant_id" = h."tenant_id" AND x."rate" = h."rate")
ON CONFLICT ("tenant_id", "code") DO NOTHING;
UPDATE "mst_item" i SET "hsn_id" = h."id" FROM "mst_hsn" h WHERE h."tenant_id" = i."tenant_id" AND h."code" = trim(i."hsn");

-- 3. Parties: the state by name or code; the city under that state; credit days become a payment term.
UPDATE "mst_party" p SET "state_id" = s."id" FROM "mst_state" s
WHERE s."tenant_id" = p."tenant_id" AND (upper(s."name") = upper(trim(p."state")) OR s."code" = upper(trim(p."state")));
-- No state given but a GSTIN: the GSTIN's first two digits name the state.
UPDATE "mst_party" p SET "state_id" = s."id" FROM "mst_state" s
WHERE p."state_id" IS NULL AND p."gstin" ~ '^[0-9]{2}' AND s."tenant_id" = p."tenant_id" AND s."gst_state_code" = substring(p."gstin" from 1 for 2);
INSERT INTO "mst_city" ("id", "tenant_id", "state_id", "name")
SELECT gen_random_uuid(), c."tenant_id", c."state_id", c."name"
FROM (SELECT DISTINCT "tenant_id", "state_id", initcap(trim("city")) AS "name" FROM "mst_party" WHERE "state_id" IS NOT NULL AND coalesce(trim("city"), '') <> '') c
ON CONFLICT ("tenant_id", "state_id", "name") DO NOTHING;
UPDATE "mst_party" p SET "city_id" = c."id" FROM "mst_city" c
WHERE c."tenant_id" = p."tenant_id" AND c."state_id" = p."state_id" AND c."name" = initcap(trim(p."city"));
INSERT INTO "mst_payment_term" ("id", "tenant_id", "code", "name", "advance_pct", "balance_pct", "trigger", "days")
SELECT gen_random_uuid(), d."tenant_id", 'CR' || d."days", 'Credit ' || d."days" || ' days from invoice', 0, 100, 'INVOICE', d."days"
FROM (SELECT DISTINCT "tenant_id", "credit_days" AS "days" FROM "mst_party" WHERE "credit_days" > 0) d
ON CONFLICT ("tenant_id", "code") DO NOTHING;
UPDATE "mst_party" p SET "payment_term_id" = t."id" FROM "mst_payment_term" t
WHERE p."credit_days" > 0 AND t."tenant_id" = p."tenant_id" AND t."code" = 'CR' || p."credit_days";

-- 4. Branches: the state whose GST code the branch has.
UPDATE "sys_branch" b SET "state_id" = s."id" FROM "mst_state" s
WHERE s."tenant_id" = b."tenant_id" AND s."gst_state_code" = b."state_code";

-- 5. Old text columns go; every item has a unit now.
ALTER TABLE "mst_item" DROP COLUMN "gst_rate", DROP COLUMN "hsn", DROP COLUMN "uom";
ALTER TABLE "mst_item" ALTER COLUMN "uom_id" SET NOT NULL;
ALTER TABLE "mst_party" DROP COLUMN "city", DROP COLUMN "credit_days", DROP COLUMN "state";

-- 6. Indexes and foreign keys (as Prisma names them).
CREATE INDEX "mst_item_uom_id_idx" ON "mst_item"("uom_id");
CREATE INDEX "mst_item_hsn_id_idx" ON "mst_item"("hsn_id");
CREATE INDEX "mst_party_city_id_idx" ON "mst_party"("city_id");
CREATE INDEX "mst_party_state_id_idx" ON "mst_party"("state_id");
CREATE INDEX "mst_party_payment_term_id_idx" ON "mst_party"("payment_term_id");
CREATE INDEX "sys_branch_state_id_idx" ON "sys_branch"("state_id");
ALTER TABLE "sys_branch" ADD CONSTRAINT "sys_branch_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "mst_state"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "mst_city"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "mst_state"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "mst_party" ADD CONSTRAINT "mst_party_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "mst_payment_term"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "mst_item" ADD CONSTRAINT "mst_item_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "mst_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mst_item" ADD CONSTRAINT "mst_item_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE SET NULL ON UPDATE CASCADE;
