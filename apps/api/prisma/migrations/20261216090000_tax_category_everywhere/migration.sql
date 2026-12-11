-- 01_DECISIONS #41 on every sales document: quotation, proforma and order lines keep the tax category they were saved
-- with (the item's override, else the HSN code's), and each document its nil rated, exempt, non-GST and zero-rated
-- value apart from the taxable value, as the invoice does. Lines saved before this keep TAXABLE as they were taxed;
-- they take their category the next time the document is saved.
ALTER TABLE "sal_quotation_line" ADD COLUMN "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE';
ALTER TABLE "sal_proforma_line" ADD COLUMN "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE';
ALTER TABLE "ord_order_line" ADD COLUMN "tax_category" TEXT NOT NULL DEFAULT 'TAXABLE';
ALTER TABLE "sal_quotation" ADD COLUMN "non_taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "sal_proforma" ADD COLUMN "non_taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "ord_order" ADD COLUMN "non_taxable_total" DECIMAL(18,2) NOT NULL DEFAULT 0;

ALTER TABLE "sal_quotation_line" ADD CONSTRAINT "sal_quotation_line_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));
ALTER TABLE "sal_proforma_line" ADD CONSTRAINT "sal_proforma_line_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));
ALTER TABLE "ord_order_line" ADD CONSTRAINT "ord_order_line_tax_category_check" CHECK ("tax_category" IN ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED'));
