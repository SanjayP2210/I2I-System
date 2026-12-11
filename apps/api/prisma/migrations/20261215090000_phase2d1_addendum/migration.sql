-- Phase 2d-1 addendum (01_DECISIONS #38 and #41).

-- 01 #38: Support (role key order_control) books and edits orders; Sales views them only. New companies get this from
-- defaultRolePermissions. Existing companies: only seeded roles never saved in Role Master (row_version 1) are
-- changed, so a role a company has customised keeps its own rights.
-- role-update:begin
INSERT INTO "sys_role_permission" ("id", "tenant_id", "role_id", "permission")
SELECT gen_random_uuid(), r."tenant_id", r."id", k."permission"
FROM "sys_role" r CROSS JOIN (VALUES
  ('ord.order.view'), ('ord.order.create'), ('ord.order.edit'), ('ord.order.export'), ('ord.order.print')
) AS k("permission")
WHERE r."key" = 'order_control' AND r."row_version" = 1
ON CONFLICT ("role_id", "permission") DO NOTHING;

DELETE FROM "sys_role_permission" p
USING "sys_role" r
WHERE p."role_id" = r."id" AND r."key" = 'sales' AND r."row_version" = 1
  AND p."permission" IN ('ord.order.create', 'ord.order.edit', 'ord.order.export', 'ord.order.print');

UPDATE "sys_role" SET "description" = 'Inquiries, quotations, proformas, order view and party view'
WHERE "key" = 'sales' AND "row_version" = 1 AND "description" = 'Inquiries, quotations, order entry and party view';
UPDATE "sys_role" SET "description" = 'Order booking, order clearance, stock block, planning and invoice clearance'
WHERE "key" = 'order_control' AND "row_version" = 1 AND "description" = 'Order clearance, stock block, planning and invoice clearance';
-- role-update:end

-- 01 #41: tax category on the HSN/SAC code, with an override on the item; the invoice line keeps the category it was
-- saved with, and the invoice its nil rated, exempt, non-GST and zero-rated value apart from the taxable value.
ALTER TABLE "mst_hsn" ADD COLUMN "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE';
ALTER TABLE "mst_item" ADD COLUMN "tax_category" TEXT;
ALTER TABLE "dis_invoice_line" ADD COLUMN "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE';
ALTER TABLE "dis_invoice" ADD COLUMN "non_taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0;

ALTER TABLE "mst_hsn" ADD CONSTRAINT "mst_hsn_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));
ALTER TABLE "mst_item" ADD CONSTRAINT "mst_item_tax_category_check" CHECK ("tax_category" IS NULL OR "tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));
ALTER TABLE "dis_invoice_line" ADD CONSTRAINT "dis_invoice_line_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));

-- 01 #39: a proforma is raised from an accepted quotation or from an order of an advance-payment customer.
ALTER TABLE "sal_proforma" ALTER COLUMN "quotation_id" DROP NOT NULL;
ALTER TABLE "sal_proforma" ADD COLUMN "order_id" UUID;
CREATE INDEX "sal_proforma_order_id_idx" ON "sal_proforma"("order_id");
ALTER TABLE "sal_proforma" ADD CONSTRAINT "sal_proforma_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ord_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sal_proforma" ADD CONSTRAINT "sal_proforma_source_check" CHECK ("quotation_id" IS NOT NULL OR "order_id" IS NOT NULL);
