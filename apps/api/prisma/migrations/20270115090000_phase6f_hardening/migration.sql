-- 6f hardening: indexes for the list order (branch, year, newest first), the audit log, the Day Book and party ledgers.
-- Plain CREATE INDEX: on a large database run it in a quiet hour (docs/DEPLOYMENT.md).
-- CreateIndex
CREATE INDEX "sys_audit_log_tenant_id_created_at_idx" ON "sys_audit_log"("tenant_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "sal_quotation_tenant_id_branch_id_fy_code_doc_date_idx" ON "sal_quotation"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "ord_order_tenant_id_branch_id_fy_code_doc_date_idx" ON "ord_order"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "dis_invoice_tenant_id_branch_id_fy_code_doc_date_idx" ON "dis_invoice"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "dis_challan_tenant_id_branch_id_fy_code_doc_date_idx" ON "dis_challan"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "pur_po_tenant_id_branch_id_fy_code_doc_date_idx" ON "pur_po"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "sto_grn_tenant_id_branch_id_fy_code_doc_date_idx" ON "sto_grn"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "acc_voucher_tenant_id_branch_id_fy_code_doc_date_idx" ON "acc_voucher"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "acc_ledger_entry_tenant_id_branch_id_txn_date_idx" ON "acc_ledger_entry"("tenant_id", "branch_id", "txn_date");

-- CreateIndex
CREATE INDEX "acc_ledger_entry_tenant_id_party_id_txn_date_idx" ON "acc_ledger_entry"("tenant_id", "party_id", "txn_date");

-- CreateIndex
CREATE INDEX "acc_receipt_tenant_id_branch_id_fy_code_doc_date_idx" ON "acc_receipt"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "acc_vendor_bill_tenant_id_branch_id_fy_code_doc_date_idx" ON "acc_vendor_bill"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

-- CreateIndex
CREATE INDEX "acc_payment_tenant_id_branch_id_fy_code_doc_date_idx" ON "acc_payment"("tenant_id", "branch_id", "fy_code", "doc_date" DESC);

