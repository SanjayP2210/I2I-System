-- AlterTable
ALTER TABLE "sys_number_series" ADD COLUMN     "gstin" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "sys_number_series_tenant_id_gstin_doc_type_fy_code_key" ON "sys_number_series"("tenant_id", "gstin", "doc_type", "fy_code");


-- A series belongs to one branch, or (invoices: INV, SINV, FOC) to one GSTIN registration: never both, never neither.
ALTER TABLE "sys_number_series" ADD CONSTRAINT "sys_number_series_scope_check" CHECK (("branch_id" IS NULL) <> ("gstin" IS NULL));
