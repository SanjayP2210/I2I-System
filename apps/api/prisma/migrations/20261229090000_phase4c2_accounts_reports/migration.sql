-- Phase 4c-2: accounts reports (Trial Balance, Day Book, Cash and Bank Book, Profit and Loss, Balance Sheet, GST
-- summary) and the books check. Reads only: no table changes; the permission keys and their grants.

-- ---------------------------------------------------------------- permissions
-- Every new key to every company's Admin role (05: Admin holds every key).
-- admin-grant:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.trial_balance.view'), ('acc.trial_balance.export'), ('acc.trial_balance.print'),
  ('acc.day_book.view'), ('acc.day_book.export'), ('acc.day_book.print'),
  ('acc.cash_bank_book.view'), ('acc.cash_bank_book.export'), ('acc.cash_bank_book.print'),
  ('acc.profit_loss.view'), ('acc.profit_loss.export'), ('acc.profit_loss.print'),
  ('acc.balance_sheet.view'), ('acc.balance_sheet.export'), ('acc.balance_sheet.print'),
  ('acc.gst_summary.view'), ('acc.gst_summary.export'), ('acc.gst_summary.print'),
  ('acc.books_check.view')
) AS k("permission")
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
-- admin-grant:end

-- The seeded Accounts role starts as a new company's does (defaultRolePermissions): every report and the books check.
-- Only seeded roles never saved in Role Master.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.trial_balance.view'), ('acc.trial_balance.export'), ('acc.trial_balance.print'),
  ('acc.day_book.view'), ('acc.day_book.export'), ('acc.day_book.print'),
  ('acc.cash_bank_book.view'), ('acc.cash_bank_book.export'), ('acc.cash_bank_book.print'),
  ('acc.profit_loss.view'), ('acc.profit_loss.export'), ('acc.profit_loss.print'),
  ('acc.balance_sheet.view'), ('acc.balance_sheet.export'), ('acc.balance_sheet.print'),
  ('acc.gst_summary.view'), ('acc.gst_summary.export'), ('acc.gst_summary.print'),
  ('acc.books_check.view')
) AS k("permission")
WHERE r."key" = 'accounts' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;

-- The seeded Owner role: the Trial Balance, Profit and Loss, Balance Sheet, GST summary and the books check.
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('acc.trial_balance.view'), ('acc.trial_balance.export'), ('acc.trial_balance.print'),
  ('acc.profit_loss.view'), ('acc.profit_loss.export'), ('acc.profit_loss.print'),
  ('acc.balance_sheet.view'), ('acc.balance_sheet.export'), ('acc.balance_sheet.print'),
  ('acc.gst_summary.view'), ('acc.gst_summary.export'), ('acc.gst_summary.print'),
  ('acc.books_check.view')
) AS k("permission")
WHERE r."key" = 'owner' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;
