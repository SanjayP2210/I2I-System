-- AlterTable
ALTER TABLE "dis_challan" ADD COLUMN     "expected_return_date" DATE;

-- AlterTable
ALTER TABLE "sto_grn_line" ADD COLUMN     "challan_line_id" UUID,
ADD COLUMN     "serial_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- CreateIndex
CREATE INDEX "sto_grn_line_challan_line_id_idx" ON "sto_grn_line"("challan_line_id");

-- AddForeignKey
ALTER TABLE "sto_grn_line" ADD CONSTRAINT "sto_grn_line_challan_line_id_fkey" FOREIGN KEY ("challan_line_id") REFERENCES "dis_challan_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "dis_challan" ADD CONSTRAINT "dis_challan_expected_return_check" CHECK ("expected_return_date" IS NULL OR ("challan_type" IN ('RETURNABLE', 'SAMPLE') AND "expected_return_date" >= "doc_date"));

-- Goods back against a returnable or sample challan come in through their own voucher type (GRN series), on QC hold.
INSERT INTO "sys_voucher_type" ("id", "tenant_id", "code", "name", "series_code", "doc_type", "stock_effect", "is_standard")
SELECT gen_random_uuid(), t."id", 'CHR', 'Challan return inward', 'GR', 'sto.grn', '1', true FROM "sys_tenant" t
ON CONFLICT ("tenant_id", "code") DO NOTHING;
