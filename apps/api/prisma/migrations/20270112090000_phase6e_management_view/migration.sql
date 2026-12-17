-- Phase 6e: the Management View. No table. The seeded Owner role (never saved in Role Master) may open the reports behind its
-- tiles, to read only. The keys exist and every Admin role holds them already.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('dis.invoice.view'),
  ('acc.receipt.view'),
  ('acc.open_item.view'),
  ('sto.stock_report.view'),
  ('pur.shortage.view'),
  ('prd.order.view'),
  ('sto.stock.view'),
  ('ser.service_request.view')
) AS k("permission")
WHERE r."key" = 'owner' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
