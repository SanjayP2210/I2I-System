-- Pre-go-live role matrix check (docs/16): view lookups the seeded roles need for the steps of docs/FULL_TEST_GUIDE.md.
-- No new permission keys (so no Admin grant). Only seeded roles never saved in Role Master (row_version = 1) get them,
-- so a role a company has customised keeps exactly its rights. Same as packages/shared/src/roles.ts LOOKUP_ROLES.

INSERT INTO "sys_role_permission" ("id","tenant_id","role_id","permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('ord.order.view'),('pur.po.view'),('sto.grn.view')) AS k("permission")
WHERE (r."key" IN ('accounts') AND r."row_version" = 1)
ON CONFLICT ("role_id","permission") DO NOTHING;

INSERT INTO "sys_role_permission" ("id","tenant_id","role_id","permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('mst.payment_term.view'),('mst.party.view'),('mst.item.view')) AS k("permission")
WHERE (r."key" IN ('order_control') AND r."row_version" = 1)
ON CONFLICT ("role_id","permission") DO NOTHING;

INSERT INTO "sys_role_permission" ("id","tenant_id","role_id","permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('prd.order.view'),('prd.jobcard.view'),('mst.item.view')) AS k("permission")
WHERE (r."key" IN ('quality') AND r."row_version" = 1)
ON CONFLICT ("role_id","permission") DO NOTHING;

INSERT INTO "sys_role_permission" ("id","tenant_id","role_id","permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES ('mst.party.view'),('mst.item.view')) AS k("permission")
WHERE (r."key" IN ('billing') AND r."row_version" = 1)
ON CONFLICT ("role_id","permission") DO NOTHING;
