-- AlterTable
ALTER TABLE "sys_role" ADD COLUMN     "key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "sys_role_tenant_id_key_key" ON "sys_role"("tenant_id", "key");


-- ---------------------------------------------------------------------------------------------------------------
-- Data. Permission keys follow 05_ROLES_PERMISSIONS (01_DECISIONS #24) and every company gets the 12 seeded roles
-- (01_DECISIONS #25). The lists below were generated from packages/shared (catalog.ts, roles.ts) on 2026-12-09.
-- ---------------------------------------------------------------------------------------------------------------

-- 1. Renamed keys: invoice belongs to Dispatch, sales return to After-sales, resources are singular.
UPDATE "sys_role_permission" SET "permission" = 'dis.invoice.'      || split_part("permission", '.', 3) WHERE "permission" LIKE 'acc.invoice.%';
UPDATE "sys_role_permission" SET "permission" = 'ser.sales_return.' || split_part("permission", '.', 3) WHERE "permission" LIKE 'dis.return.%';
UPDATE "sys_role_permission" SET "permission" = 'sys.role.'         || split_part("permission", '.', 3) WHERE "permission" LIKE 'sys.roles.%';
UPDATE "sys_role_permission" SET "permission" = 'sys.user.'         || split_part("permission", '.', 3) WHERE "permission" LIKE 'sys.users.%';
UPDATE "sys_role_permission" SET "permission" = 'sys.setting.'      || split_part("permission", '.', 3) WHERE "permission" LIKE 'sys.settings.%';

-- 2. The catalog (297 keys). Keys it no longer has are removed: actions that do not apply
--    to a screen, such as delete on masters (deactivated instead) or delete on documents (cancelled instead).
CREATE TEMP TABLE "_catalog" ("permission" TEXT PRIMARY KEY);
INSERT INTO "_catalog" ("permission") VALUES
  ('sys.user.view'), ('sys.user.create'), ('sys.user.edit'), ('sys.user.export'),
  ('sys.user.print'), ('sys.role.view'), ('sys.role.create'), ('sys.role.edit'),
  ('sys.role.delete'), ('sys.role.export'), ('sys.role.print'), ('sys.setting.view'),
  ('sys.setting.edit'), ('sys.audit.view'), ('sys.audit.export'), ('sys.audit.print'),
  ('sys.import.view'), ('sys.import.create'), ('mst.party.view'), ('mst.party.create'),
  ('mst.party.edit'), ('mst.party.approve'), ('mst.party.export'), ('mst.party.print'),
  ('mst.item.view'), ('mst.item.create'), ('mst.item.edit'), ('mst.item.approve'),
  ('mst.item.export'), ('mst.item.print'), ('mst.ledger.view'), ('mst.ledger.create'),
  ('mst.ledger.edit'), ('mst.ledger.approve'), ('mst.ledger.export'), ('mst.ledger.print'),
  ('sal.inquiry.view'), ('sal.inquiry.create'), ('sal.inquiry.edit'), ('sal.inquiry.approve'),
  ('sal.inquiry.cancel'), ('sal.inquiry.export'), ('sal.inquiry.print'), ('sal.visit.view'),
  ('sal.visit.create'), ('sal.visit.edit'), ('sal.visit.approve'), ('sal.visit.cancel'),
  ('sal.visit.export'), ('sal.visit.print'), ('sal.quotation.view'), ('sal.quotation.create'),
  ('sal.quotation.edit'), ('sal.quotation.approve'), ('sal.quotation.cancel'), ('sal.quotation.export'),
  ('sal.quotation.print'), ('sal.proforma.view'), ('sal.proforma.create'), ('sal.proforma.edit'),
  ('sal.proforma.approve'), ('sal.proforma.cancel'), ('sal.proforma.export'), ('sal.proforma.print'),
  ('ord.order.view'), ('ord.order.create'), ('ord.order.edit'), ('ord.order.approve'),
  ('ord.order.cancel'), ('ord.order.export'), ('ord.order.print'), ('ord.clearance.view'),
  ('ord.clearance.create'), ('ord.clearance.edit'), ('ord.clearance.approve'), ('ord.clearance.cancel'),
  ('ord.clearance.export'), ('ord.clearance.print'), ('ord.stock_block.view'), ('ord.stock_block.create'),
  ('ord.stock_block.edit'), ('ord.stock_block.approve'), ('ord.stock_block.cancel'), ('ord.stock_block.export'),
  ('ord.stock_block.print'), ('ord.plan.view'), ('ord.plan.edit'), ('ord.plan.export'),
  ('ord.plan.print'), ('ord.invoice_clearance.view'), ('ord.invoice_clearance.create'), ('ord.invoice_clearance.approve'),
  ('ord.invoice_clearance.override'), ('ord.invoice_clearance.export'), ('ord.invoice_clearance.print'), ('pur.shortage.view'),
  ('pur.shortage.export'), ('pur.shortage.print'), ('pur.indent.view'), ('pur.indent.create'),
  ('pur.indent.edit'), ('pur.indent.approve'), ('pur.indent.cancel'), ('pur.indent.export'),
  ('pur.indent.print'), ('pur.po.view'), ('pur.po.create'), ('pur.po.edit'),
  ('pur.po.approve'), ('pur.po.cancel'), ('pur.po.export'), ('pur.po.print'),
  ('sto.gate_pass.view'), ('sto.gate_pass.create'), ('sto.gate_pass.edit'), ('sto.gate_pass.approve'),
  ('sto.gate_pass.cancel'), ('sto.gate_pass.export'), ('sto.gate_pass.print'), ('sto.grn.view'),
  ('sto.grn.create'), ('sto.grn.edit'), ('sto.grn.approve'), ('sto.grn.cancel'),
  ('sto.grn.export'), ('sto.grn.print'), ('sto.issue.view'), ('sto.issue.create'),
  ('sto.issue.edit'), ('sto.issue.approve'), ('sto.issue.cancel'), ('sto.issue.export'),
  ('sto.issue.print'), ('sto.stock.view'), ('sto.stock.export'), ('sto.stock.print'),
  ('qc.inward.view'), ('qc.inward.create'), ('qc.inward.edit'), ('qc.inward.approve'),
  ('qc.inward.cancel'), ('qc.inward.export'), ('qc.inward.print'), ('qc.inspection.view'),
  ('qc.inspection.create'), ('qc.inspection.edit'), ('qc.inspection.approve'), ('qc.inspection.cancel'),
  ('qc.inspection.export'), ('qc.inspection.print'), ('qc.rejection_memo.view'), ('qc.rejection_memo.create'),
  ('qc.rejection_memo.edit'), ('qc.rejection_memo.approve'), ('qc.rejection_memo.cancel'), ('qc.rejection_memo.export'),
  ('qc.rejection_memo.print'), ('prd.bom.view'), ('prd.bom.create'), ('prd.bom.edit'),
  ('prd.bom.approve'), ('prd.bom.cancel'), ('prd.bom.export'), ('prd.bom.print'),
  ('prd.order.view'), ('prd.order.create'), ('prd.order.edit'), ('prd.order.approve'),
  ('prd.order.cancel'), ('prd.order.export'), ('prd.order.print'), ('dis.invoice.view'),
  ('dis.invoice.create'), ('dis.invoice.edit'), ('dis.invoice.approve'), ('dis.invoice.cancel'),
  ('dis.invoice.export'), ('dis.invoice.print'), ('dis.challan.view'), ('dis.challan.create'),
  ('dis.challan.edit'), ('dis.challan.approve'), ('dis.challan.cancel'), ('dis.challan.export'),
  ('dis.challan.print'), ('dis.eway_bill.view'), ('dis.eway_bill.create'), ('dis.eway_bill.edit'),
  ('dis.eway_bill.approve'), ('dis.eway_bill.cancel'), ('dis.eway_bill.export'), ('dis.eway_bill.print'),
  ('dis.serial.view'), ('dis.serial.create'), ('dis.serial.edit'), ('dis.serial.export'),
  ('dis.serial.print'), ('acc.vendor_bill.view'), ('acc.vendor_bill.create'), ('acc.vendor_bill.edit'),
  ('acc.vendor_bill.approve'), ('acc.vendor_bill.cancel'), ('acc.vendor_bill.export'), ('acc.vendor_bill.print'),
  ('acc.payment.view'), ('acc.payment.create'), ('acc.payment.edit'), ('acc.payment.approve'),
  ('acc.payment.cancel'), ('acc.payment.export'), ('acc.payment.print'), ('acc.receipt.view'),
  ('acc.receipt.create'), ('acc.receipt.edit'), ('acc.receipt.approve'), ('acc.receipt.cancel'),
  ('acc.receipt.export'), ('acc.receipt.print'), ('acc.journal.view'), ('acc.journal.create'),
  ('acc.journal.edit'), ('acc.journal.approve'), ('acc.journal.cancel'), ('acc.journal.export'),
  ('acc.journal.print'), ('acc.note.view'), ('acc.note.create'), ('acc.note.edit'),
  ('acc.note.approve'), ('acc.note.cancel'), ('acc.note.export'), ('acc.note.print'),
  ('ser.service_request.view'), ('ser.service_request.create'), ('ser.service_request.edit'), ('ser.service_request.approve'),
  ('ser.service_request.cancel'), ('ser.service_request.export'), ('ser.service_request.print'), ('ser.free_replacement.view'),
  ('ser.free_replacement.create'), ('ser.free_replacement.edit'), ('ser.free_replacement.approve'), ('ser.free_replacement.cancel'),
  ('ser.free_replacement.export'), ('ser.free_replacement.print'), ('ser.repair_jobcard.view'), ('ser.repair_jobcard.create'),
  ('ser.repair_jobcard.edit'), ('ser.repair_jobcard.approve'), ('ser.repair_jobcard.cancel'), ('ser.repair_jobcard.export'),
  ('ser.repair_jobcard.print'), ('ser.sales_return.view'), ('ser.sales_return.create'), ('ser.sales_return.edit'),
  ('ser.sales_return.approve'), ('ser.sales_return.cancel'), ('ser.sales_return.export'), ('ser.sales_return.print'),
  ('exp.cash_voucher.view'), ('exp.cash_voucher.create'), ('exp.cash_voucher.edit'), ('exp.cash_voucher.approve'),
  ('exp.cash_voucher.cancel'), ('exp.cash_voucher.export'), ('exp.cash_voucher.print'), ('exp.petrol_bill.view'),
  ('exp.petrol_bill.create'), ('exp.petrol_bill.edit'), ('exp.petrol_bill.approve'), ('exp.petrol_bill.cancel'),
  ('exp.petrol_bill.export'), ('exp.petrol_bill.print'), ('exp.ta_bill.view'), ('exp.ta_bill.create'),
  ('exp.ta_bill.edit'), ('exp.ta_bill.approve'), ('exp.ta_bill.cancel'), ('exp.ta_bill.export'),
  ('exp.ta_bill.print'), ('exp.tour_advance.view'), ('exp.tour_advance.create'), ('exp.tour_advance.edit'),
  ('exp.tour_advance.approve'), ('exp.tour_advance.cancel'), ('exp.tour_advance.export'), ('exp.tour_advance.print'),
  ('rpt.order.view'), ('rpt.order.export'), ('rpt.order.print'), ('rpt.invoice.view'),
  ('rpt.invoice.export'), ('rpt.invoice.print'), ('rpt.management.view'), ('rpt.management.export'),
  ('rpt.management.print');
DELETE FROM "sys_role_permission" WHERE "permission" NOT IN (SELECT "permission" FROM "_catalog");

-- 3. The seeded Admin role of every company takes the key 'admin' and every key in the catalog.
UPDATE "sys_role" SET "key" = 'admin' WHERE "name" = 'Admin' AND "is_system" = true AND "key" IS NULL;
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", c."permission"
FROM "sys_role" r CROSS JOIN "_catalog" c
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;

-- 4. The other 11 seeded roles. A company's own role with the seeded name (and no key) takes the key and keeps its
--    rights; otherwise the role is created with its starting rights.
CREATE TEMP TABLE "_seeded" ("key" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "description" TEXT NOT NULL);
INSERT INTO "_seeded" ("key", "name", "description") VALUES
  ('owner', 'Owner / Management', 'Reports, dashboard and high-value approvals'),
  ('sales', 'Sales', 'Inquiries, quotations, order entry and party view'),
  ('order_control', 'Order control and planning', 'Order clearance, stock block, planning and invoice clearance'),
  ('design', 'Design and BOM', 'Part codes and bills of material'),
  ('production', 'Production', 'Production orders, indents for customised parts, inspection'),
  ('purchase', 'Purchase', 'Shortage, indents and purchase orders'),
  ('stores', 'Stores', 'Gate pass, GRN, issue and stock'),
  ('quality', 'Quality', 'QC inward, inspection and rejection memos'),
  ('billing', 'Dispatch and billing', 'Invoices, challans, e-way bills and dispatch serials'),
  ('accounts', 'Accounts', 'Vendor bills, payments, receipts, journals and notes'),
  ('service', 'Service', 'Service requests, free replacements, repairs and returns');

UPDATE "sys_role" r SET "key" = s."key", "is_system" = true
FROM "_seeded" s
WHERE r."name" = s."name" AND r."key" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "sys_role" x WHERE x."tenant_id" = r."tenant_id" AND x."key" = s."key");

CREATE TEMP TABLE "_grant" ("key" TEXT NOT NULL, "permission" TEXT NOT NULL);
INSERT INTO "_grant" ("key", "permission") VALUES
  ('owner', 'sys.audit.view'), ('owner', 'sys.audit.export'), ('owner', 'sys.audit.print'),
  ('owner', 'exp.cash_voucher.view'), ('owner', 'exp.cash_voucher.create'), ('owner', 'exp.cash_voucher.edit'),
  ('owner', 'exp.cash_voucher.export'), ('owner', 'exp.cash_voucher.print'), ('owner', 'exp.petrol_bill.view'),
  ('owner', 'exp.petrol_bill.create'), ('owner', 'exp.petrol_bill.edit'), ('owner', 'exp.petrol_bill.export'),
  ('owner', 'exp.petrol_bill.print'), ('owner', 'exp.ta_bill.view'), ('owner', 'exp.ta_bill.create'),
  ('owner', 'exp.ta_bill.edit'), ('owner', 'exp.ta_bill.export'), ('owner', 'exp.ta_bill.print'),
  ('owner', 'exp.tour_advance.view'), ('owner', 'exp.tour_advance.create'), ('owner', 'exp.tour_advance.edit'),
  ('owner', 'exp.tour_advance.export'), ('owner', 'exp.tour_advance.print'), ('owner', 'rpt.order.view'),
  ('owner', 'rpt.order.export'), ('owner', 'rpt.order.print'), ('owner', 'rpt.invoice.view'),
  ('owner', 'rpt.invoice.export'), ('owner', 'rpt.invoice.print'), ('owner', 'rpt.management.view'),
  ('owner', 'rpt.management.export'), ('owner', 'rpt.management.print'), ('sales', 'mst.party.view'),
  ('sales', 'mst.party.create'), ('sales', 'mst.party.edit'), ('sales', 'mst.party.export'),
  ('sales', 'mst.party.print'), ('sales', 'sal.inquiry.view'), ('sales', 'sal.inquiry.create'),
  ('sales', 'sal.inquiry.edit'), ('sales', 'sal.inquiry.export'), ('sales', 'sal.inquiry.print'),
  ('sales', 'sal.visit.view'), ('sales', 'sal.visit.create'), ('sales', 'sal.visit.edit'),
  ('sales', 'sal.visit.export'), ('sales', 'sal.visit.print'), ('sales', 'sal.quotation.view'),
  ('sales', 'sal.quotation.create'), ('sales', 'sal.quotation.edit'), ('sales', 'sal.quotation.export'),
  ('sales', 'sal.quotation.print'), ('sales', 'sal.proforma.view'), ('sales', 'sal.proforma.create'),
  ('sales', 'sal.proforma.edit'), ('sales', 'sal.proforma.export'), ('sales', 'sal.proforma.print'),
  ('sales', 'ord.order.view'), ('sales', 'ord.order.create'), ('sales', 'ord.order.edit'),
  ('sales', 'ord.order.export'), ('sales', 'ord.order.print'), ('sales', 'ser.sales_return.view'),
  ('sales', 'ser.sales_return.create'), ('sales', 'ser.sales_return.edit'), ('sales', 'ser.sales_return.export'),
  ('sales', 'ser.sales_return.print'), ('sales', 'exp.cash_voucher.view'), ('sales', 'exp.cash_voucher.create'),
  ('sales', 'exp.cash_voucher.edit'), ('sales', 'exp.cash_voucher.export'), ('sales', 'exp.cash_voucher.print'),
  ('sales', 'exp.petrol_bill.view'), ('sales', 'exp.petrol_bill.create'), ('sales', 'exp.petrol_bill.edit'),
  ('sales', 'exp.petrol_bill.export'), ('sales', 'exp.petrol_bill.print'), ('sales', 'exp.ta_bill.view'),
  ('sales', 'exp.ta_bill.create'), ('sales', 'exp.ta_bill.edit'), ('sales', 'exp.ta_bill.export'),
  ('sales', 'exp.ta_bill.print'), ('sales', 'exp.tour_advance.view'), ('sales', 'exp.tour_advance.create'),
  ('sales', 'exp.tour_advance.edit'), ('sales', 'exp.tour_advance.export'), ('sales', 'exp.tour_advance.print'),
  ('order_control', 'ord.order.view'), ('order_control', 'ord.order.create'), ('order_control', 'ord.order.edit'),
  ('order_control', 'ord.order.export'), ('order_control', 'ord.order.print'), ('order_control', 'ord.clearance.view'),
  ('order_control', 'ord.clearance.create'), ('order_control', 'ord.clearance.edit'), ('order_control', 'ord.clearance.export'),
  ('order_control', 'ord.clearance.print'), ('order_control', 'ord.stock_block.view'), ('order_control', 'ord.stock_block.create'),
  ('order_control', 'ord.stock_block.edit'), ('order_control', 'ord.stock_block.export'), ('order_control', 'ord.stock_block.print'),
  ('order_control', 'ord.plan.view'), ('order_control', 'ord.plan.edit'), ('order_control', 'ord.plan.export'),
  ('order_control', 'ord.plan.print'), ('order_control', 'ord.invoice_clearance.view'), ('order_control', 'ord.invoice_clearance.create'),
  ('order_control', 'ord.invoice_clearance.export'), ('order_control', 'ord.invoice_clearance.print'), ('order_control', 'exp.cash_voucher.view'),
  ('order_control', 'exp.cash_voucher.create'), ('order_control', 'exp.cash_voucher.edit'), ('order_control', 'exp.cash_voucher.export'),
  ('order_control', 'exp.cash_voucher.print'), ('order_control', 'exp.petrol_bill.view'), ('order_control', 'exp.petrol_bill.create'),
  ('order_control', 'exp.petrol_bill.edit'), ('order_control', 'exp.petrol_bill.export'), ('order_control', 'exp.petrol_bill.print'),
  ('order_control', 'exp.ta_bill.view'), ('order_control', 'exp.ta_bill.create'), ('order_control', 'exp.ta_bill.edit'),
  ('order_control', 'exp.ta_bill.export'), ('order_control', 'exp.ta_bill.print'), ('order_control', 'exp.tour_advance.view'),
  ('order_control', 'exp.tour_advance.create'), ('order_control', 'exp.tour_advance.edit'), ('order_control', 'exp.tour_advance.export'),
  ('order_control', 'exp.tour_advance.print'), ('order_control', 'rpt.order.view'), ('order_control', 'rpt.order.export'),
  ('order_control', 'rpt.order.print'), ('design', 'mst.item.view'), ('design', 'mst.item.create'),
  ('design', 'mst.item.edit'), ('design', 'mst.item.export'), ('design', 'mst.item.print'),
  ('design', 'prd.bom.view'), ('design', 'prd.bom.create'), ('design', 'prd.bom.edit'),
  ('design', 'prd.bom.export'), ('design', 'prd.bom.print'), ('design', 'exp.cash_voucher.view'),
  ('design', 'exp.cash_voucher.create'), ('design', 'exp.cash_voucher.edit'), ('design', 'exp.cash_voucher.export'),
  ('design', 'exp.cash_voucher.print'), ('design', 'exp.petrol_bill.view'), ('design', 'exp.petrol_bill.create'),
  ('design', 'exp.petrol_bill.edit'), ('design', 'exp.petrol_bill.export'), ('design', 'exp.petrol_bill.print'),
  ('design', 'exp.ta_bill.view'), ('design', 'exp.ta_bill.create'), ('design', 'exp.ta_bill.edit'),
  ('design', 'exp.ta_bill.export'), ('design', 'exp.ta_bill.print'), ('design', 'exp.tour_advance.view'),
  ('design', 'exp.tour_advance.create'), ('design', 'exp.tour_advance.edit'), ('design', 'exp.tour_advance.export'),
  ('design', 'exp.tour_advance.print'), ('production', 'pur.indent.view'), ('production', 'pur.indent.create'),
  ('production', 'pur.indent.edit'), ('production', 'pur.indent.export'), ('production', 'pur.indent.print'),
  ('production', 'sto.stock.view'), ('production', 'sto.stock.export'), ('production', 'sto.stock.print'),
  ('production', 'qc.inspection.view'), ('production', 'qc.inspection.create'), ('production', 'qc.inspection.edit'),
  ('production', 'qc.inspection.export'), ('production', 'qc.inspection.print'), ('production', 'prd.order.view'),
  ('production', 'prd.order.create'), ('production', 'prd.order.edit'), ('production', 'prd.order.export'),
  ('production', 'prd.order.print'), ('production', 'exp.cash_voucher.view'), ('production', 'exp.cash_voucher.create'),
  ('production', 'exp.cash_voucher.edit'), ('production', 'exp.cash_voucher.export'), ('production', 'exp.cash_voucher.print'),
  ('production', 'exp.petrol_bill.view'), ('production', 'exp.petrol_bill.create'), ('production', 'exp.petrol_bill.edit'),
  ('production', 'exp.petrol_bill.export'), ('production', 'exp.petrol_bill.print'), ('production', 'exp.ta_bill.view'),
  ('production', 'exp.ta_bill.create'), ('production', 'exp.ta_bill.edit'), ('production', 'exp.ta_bill.export'),
  ('production', 'exp.ta_bill.print'), ('production', 'exp.tour_advance.view'), ('production', 'exp.tour_advance.create'),
  ('production', 'exp.tour_advance.edit'), ('production', 'exp.tour_advance.export'), ('production', 'exp.tour_advance.print'),
  ('purchase', 'mst.item.view'), ('purchase', 'mst.item.create'), ('purchase', 'mst.item.edit'),
  ('purchase', 'mst.item.export'), ('purchase', 'mst.item.print'), ('purchase', 'pur.shortage.view'),
  ('purchase', 'pur.shortage.export'), ('purchase', 'pur.shortage.print'), ('purchase', 'pur.indent.view'),
  ('purchase', 'pur.indent.create'), ('purchase', 'pur.indent.edit'), ('purchase', 'pur.indent.export'),
  ('purchase', 'pur.indent.print'), ('purchase', 'pur.po.view'), ('purchase', 'pur.po.create'),
  ('purchase', 'pur.po.edit'), ('purchase', 'pur.po.export'), ('purchase', 'pur.po.print'),
  ('purchase', 'sto.stock.view'), ('purchase', 'sto.stock.export'), ('purchase', 'sto.stock.print'),
  ('purchase', 'exp.cash_voucher.view'), ('purchase', 'exp.cash_voucher.create'), ('purchase', 'exp.cash_voucher.edit'),
  ('purchase', 'exp.cash_voucher.export'), ('purchase', 'exp.cash_voucher.print'), ('purchase', 'exp.petrol_bill.view'),
  ('purchase', 'exp.petrol_bill.create'), ('purchase', 'exp.petrol_bill.edit'), ('purchase', 'exp.petrol_bill.export'),
  ('purchase', 'exp.petrol_bill.print'), ('purchase', 'exp.ta_bill.view'), ('purchase', 'exp.ta_bill.create'),
  ('purchase', 'exp.ta_bill.edit'), ('purchase', 'exp.ta_bill.export'), ('purchase', 'exp.ta_bill.print'),
  ('purchase', 'exp.tour_advance.view'), ('purchase', 'exp.tour_advance.create'), ('purchase', 'exp.tour_advance.edit'),
  ('purchase', 'exp.tour_advance.export'), ('purchase', 'exp.tour_advance.print'), ('stores', 'mst.item.view'),
  ('stores', 'mst.item.create'), ('stores', 'mst.item.edit'), ('stores', 'mst.item.export'),
  ('stores', 'mst.item.print'), ('stores', 'sto.gate_pass.view'), ('stores', 'sto.gate_pass.create'),
  ('stores', 'sto.gate_pass.edit'), ('stores', 'sto.gate_pass.export'), ('stores', 'sto.gate_pass.print'),
  ('stores', 'sto.grn.view'), ('stores', 'sto.grn.create'), ('stores', 'sto.grn.edit'),
  ('stores', 'sto.grn.export'), ('stores', 'sto.grn.print'), ('stores', 'sto.issue.view'),
  ('stores', 'sto.issue.create'), ('stores', 'sto.issue.edit'), ('stores', 'sto.issue.export'),
  ('stores', 'sto.issue.print'), ('stores', 'sto.stock.view'), ('stores', 'sto.stock.export'),
  ('stores', 'sto.stock.print'), ('stores', 'dis.challan.view'), ('stores', 'dis.challan.create'),
  ('stores', 'dis.challan.edit'), ('stores', 'dis.challan.export'), ('stores', 'dis.challan.print'),
  ('stores', 'dis.serial.view'), ('stores', 'dis.serial.create'), ('stores', 'dis.serial.edit'),
  ('stores', 'dis.serial.export'), ('stores', 'dis.serial.print'), ('stores', 'exp.cash_voucher.view'),
  ('stores', 'exp.cash_voucher.create'), ('stores', 'exp.cash_voucher.edit'), ('stores', 'exp.cash_voucher.export'),
  ('stores', 'exp.cash_voucher.print'), ('stores', 'exp.petrol_bill.view'), ('stores', 'exp.petrol_bill.create'),
  ('stores', 'exp.petrol_bill.edit'), ('stores', 'exp.petrol_bill.export'), ('stores', 'exp.petrol_bill.print'),
  ('stores', 'exp.ta_bill.view'), ('stores', 'exp.ta_bill.create'), ('stores', 'exp.ta_bill.edit'),
  ('stores', 'exp.ta_bill.export'), ('stores', 'exp.ta_bill.print'), ('stores', 'exp.tour_advance.view'),
  ('stores', 'exp.tour_advance.create'), ('stores', 'exp.tour_advance.edit'), ('stores', 'exp.tour_advance.export'),
  ('stores', 'exp.tour_advance.print'), ('quality', 'qc.inward.view'), ('quality', 'qc.inward.create'),
  ('quality', 'qc.inward.edit'), ('quality', 'qc.inward.export'), ('quality', 'qc.inward.print'),
  ('quality', 'qc.inspection.view'), ('quality', 'qc.inspection.create'), ('quality', 'qc.inspection.edit'),
  ('quality', 'qc.inspection.export'), ('quality', 'qc.inspection.print'), ('quality', 'qc.rejection_memo.view'),
  ('quality', 'qc.rejection_memo.create'), ('quality', 'qc.rejection_memo.edit'), ('quality', 'qc.rejection_memo.export'),
  ('quality', 'qc.rejection_memo.print'), ('quality', 'exp.cash_voucher.view'), ('quality', 'exp.cash_voucher.create'),
  ('quality', 'exp.cash_voucher.edit'), ('quality', 'exp.cash_voucher.export'), ('quality', 'exp.cash_voucher.print'),
  ('quality', 'exp.petrol_bill.view'), ('quality', 'exp.petrol_bill.create'), ('quality', 'exp.petrol_bill.edit'),
  ('quality', 'exp.petrol_bill.export'), ('quality', 'exp.petrol_bill.print'), ('quality', 'exp.ta_bill.view'),
  ('quality', 'exp.ta_bill.create'), ('quality', 'exp.ta_bill.edit'), ('quality', 'exp.ta_bill.export'),
  ('quality', 'exp.ta_bill.print'), ('quality', 'exp.tour_advance.view'), ('quality', 'exp.tour_advance.create'),
  ('quality', 'exp.tour_advance.edit'), ('quality', 'exp.tour_advance.export'), ('quality', 'exp.tour_advance.print'),
  ('billing', 'dis.invoice.view'), ('billing', 'dis.invoice.create'), ('billing', 'dis.invoice.edit'),
  ('billing', 'dis.invoice.export'), ('billing', 'dis.invoice.print'), ('billing', 'dis.challan.view'),
  ('billing', 'dis.challan.create'), ('billing', 'dis.challan.edit'), ('billing', 'dis.challan.export'),
  ('billing', 'dis.challan.print'), ('billing', 'dis.eway_bill.view'), ('billing', 'dis.eway_bill.create'),
  ('billing', 'dis.eway_bill.edit'), ('billing', 'dis.eway_bill.export'), ('billing', 'dis.eway_bill.print'),
  ('billing', 'dis.serial.view'), ('billing', 'dis.serial.create'), ('billing', 'dis.serial.edit'),
  ('billing', 'dis.serial.export'), ('billing', 'dis.serial.print'), ('billing', 'exp.cash_voucher.view'),
  ('billing', 'exp.cash_voucher.create'), ('billing', 'exp.cash_voucher.edit'), ('billing', 'exp.cash_voucher.export'),
  ('billing', 'exp.cash_voucher.print'), ('billing', 'exp.petrol_bill.view'), ('billing', 'exp.petrol_bill.create'),
  ('billing', 'exp.petrol_bill.edit'), ('billing', 'exp.petrol_bill.export'), ('billing', 'exp.petrol_bill.print'),
  ('billing', 'exp.ta_bill.view'), ('billing', 'exp.ta_bill.create'), ('billing', 'exp.ta_bill.edit'),
  ('billing', 'exp.ta_bill.export'), ('billing', 'exp.ta_bill.print'), ('billing', 'exp.tour_advance.view'),
  ('billing', 'exp.tour_advance.create'), ('billing', 'exp.tour_advance.edit'), ('billing', 'exp.tour_advance.export'),
  ('billing', 'exp.tour_advance.print'), ('billing', 'rpt.invoice.view'), ('billing', 'rpt.invoice.export'),
  ('billing', 'rpt.invoice.print'), ('accounts', 'mst.party.view'), ('accounts', 'mst.party.create'),
  ('accounts', 'mst.party.edit'), ('accounts', 'mst.party.export'), ('accounts', 'mst.party.print'),
  ('accounts', 'mst.ledger.view'), ('accounts', 'mst.ledger.create'), ('accounts', 'mst.ledger.edit'),
  ('accounts', 'mst.ledger.export'), ('accounts', 'mst.ledger.print'), ('accounts', 'acc.vendor_bill.view'),
  ('accounts', 'acc.vendor_bill.create'), ('accounts', 'acc.vendor_bill.edit'), ('accounts', 'acc.vendor_bill.export'),
  ('accounts', 'acc.vendor_bill.print'), ('accounts', 'acc.payment.view'), ('accounts', 'acc.payment.create'),
  ('accounts', 'acc.payment.edit'), ('accounts', 'acc.payment.export'), ('accounts', 'acc.payment.print'),
  ('accounts', 'acc.receipt.view'), ('accounts', 'acc.receipt.create'), ('accounts', 'acc.receipt.edit'),
  ('accounts', 'acc.receipt.export'), ('accounts', 'acc.receipt.print'), ('accounts', 'acc.journal.view'),
  ('accounts', 'acc.journal.create'), ('accounts', 'acc.journal.edit'), ('accounts', 'acc.journal.export'),
  ('accounts', 'acc.journal.print'), ('accounts', 'acc.note.view'), ('accounts', 'acc.note.create'),
  ('accounts', 'acc.note.edit'), ('accounts', 'acc.note.export'), ('accounts', 'acc.note.print'),
  ('accounts', 'exp.cash_voucher.view'), ('accounts', 'exp.cash_voucher.create'), ('accounts', 'exp.cash_voucher.edit'),
  ('accounts', 'exp.cash_voucher.export'), ('accounts', 'exp.cash_voucher.print'), ('accounts', 'exp.petrol_bill.view'),
  ('accounts', 'exp.petrol_bill.create'), ('accounts', 'exp.petrol_bill.edit'), ('accounts', 'exp.petrol_bill.export'),
  ('accounts', 'exp.petrol_bill.print'), ('accounts', 'exp.ta_bill.view'), ('accounts', 'exp.ta_bill.create'),
  ('accounts', 'exp.ta_bill.edit'), ('accounts', 'exp.ta_bill.export'), ('accounts', 'exp.ta_bill.print'),
  ('accounts', 'exp.tour_advance.view'), ('accounts', 'exp.tour_advance.create'), ('accounts', 'exp.tour_advance.edit'),
  ('accounts', 'exp.tour_advance.export'), ('accounts', 'exp.tour_advance.print'), ('service', 'ser.service_request.view'),
  ('service', 'ser.service_request.create'), ('service', 'ser.service_request.edit'), ('service', 'ser.service_request.export'),
  ('service', 'ser.service_request.print'), ('service', 'ser.free_replacement.view'), ('service', 'ser.free_replacement.create'),
  ('service', 'ser.free_replacement.edit'), ('service', 'ser.free_replacement.export'), ('service', 'ser.free_replacement.print'),
  ('service', 'ser.repair_jobcard.view'), ('service', 'ser.repair_jobcard.create'), ('service', 'ser.repair_jobcard.edit'),
  ('service', 'ser.repair_jobcard.export'), ('service', 'ser.repair_jobcard.print'), ('service', 'ser.sales_return.view'),
  ('service', 'ser.sales_return.create'), ('service', 'ser.sales_return.edit'), ('service', 'ser.sales_return.export'),
  ('service', 'ser.sales_return.print'), ('service', 'exp.cash_voucher.view'), ('service', 'exp.cash_voucher.create'),
  ('service', 'exp.cash_voucher.edit'), ('service', 'exp.cash_voucher.export'), ('service', 'exp.cash_voucher.print'),
  ('service', 'exp.petrol_bill.view'), ('service', 'exp.petrol_bill.create'), ('service', 'exp.petrol_bill.edit'),
  ('service', 'exp.petrol_bill.export'), ('service', 'exp.petrol_bill.print'), ('service', 'exp.ta_bill.view'),
  ('service', 'exp.ta_bill.create'), ('service', 'exp.ta_bill.edit'), ('service', 'exp.ta_bill.export'),
  ('service', 'exp.ta_bill.print'), ('service', 'exp.tour_advance.view'), ('service', 'exp.tour_advance.create'),
  ('service', 'exp.tour_advance.edit'), ('service', 'exp.tour_advance.export'), ('service', 'exp.tour_advance.print');

WITH created AS (
  INSERT INTO "sys_role" ("id", "tenant_id", "key", "name", "description", "is_system")
  SELECT gen_random_uuid(), t."id", s."key", s."name", s."description", true
  FROM "sys_tenant" t CROSS JOIN "_seeded" s
  WHERE NOT EXISTS (SELECT 1 FROM "sys_role" r WHERE r."tenant_id" = t."id" AND r."key" = s."key")
  RETURNING "id", "tenant_id", "key"
)
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), c."tenant_id", c."id", g."permission"
FROM created c JOIN "_grant" g ON g."key" = c."key";

DROP TABLE "_catalog";
DROP TABLE "_seeded";
DROP TABLE "_grant";
