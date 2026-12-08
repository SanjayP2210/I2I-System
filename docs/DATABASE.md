# Database

## Conventions
- Table prefixes: sys_ system, mst_ masters, sal_ sales, ord_ orders, pur_ purchase, sto_ stores, qc_ quality, prd_ production, dis_ dispatch, acc_ accounts, ser_ service, exp_ expense, com_ communication, int_ integrations.
- Common columns on every entity table: id uuid, tenant_id uuid, created_at, created_by, updated_at, updated_by, row_version int, plus is_active boolean on masters and other records that can be deactivated. created_by/updated_by are user ids without a foreign key (null for seed rows).
- Exceptions: child rows that are always replaced together with their parent (sys_role_permission, sys_role_hidden_field, sys_user_role, document _line tables) rely on the parent's columns; append-only logs (sys_audit_log, sto_stock_ledger, acc_ledger_entry) have created_at only. sys_tenant has no tenant_id. sys_user_device (sessions) has the standard columns plus token_hash (unique, SHA-256 of the refresh token; the token itself is never stored), expires_at, last_seen_at, revoked_at.
- Document header tables also have: branch_id, fy_id, doc_no, doc_date, status, entry_by, entry_at, checked_by, checked_at, auth_by, auth_at (auth_by must differ from entry_by), remarks.
- Document line tables reference the header with header_id and keep line_no.
- Unique keys always include tenant_id, e.g. (tenant_id, code).
- Never hard-delete business documents: cancel with a status and reason. Masters are deactivated, not deleted.
- Prisma models use @map to snake_case table and column names.

## Phase 1 tables (already in apps/api/prisma/schema.prisma)
sys_tenant, sys_branch, sys_fy, sys_user, sys_role, sys_role_permission (approval_limit), sys_role_hidden_field, sys_user_role, sys_user_device, sys_number_series, sys_audit_log, mst_party, mst_item, mst_ledger.

## Planned tables by module (refine when each phase starts)
- Masters: mst_party_contact, mst_party_address, mst_item_group, mst_uom, mst_tax, mst_payment_term, mst_bank, mst_warehouse
- Sales: sal_visit, sal_quotation (+_line), sal_proforma (+_line)
- Orders: ord_order (+_line), ord_clearance, ord_stock_block, ord_planning
- Production: prd_order (+_line), prd_bom, prd_issue, prd_completion
- Purchase: pur_shortage, pur_indent (+_line), pur_po (+_line), pur_vendor_bill (+_line), pur_debit_note
- Stores: sto_gate_pass, sto_grn (+_line), sto_stock_ledger, sto_issue, sto_transfer, sto_serial
- Quality: qc_inspection (+_line), qc_reject
- Dispatch: dis_challan (+_line), dis_serial, dis_return
- Accounts: acc_invoice (+_line), acc_invoice_clearance, acc_receipt, acc_receipt_allocation, acc_voucher, acc_ledger_entry, acc_credit_note
- Integrations: int_einvoice_log, int_eway_log, int_gsp_credential (encrypted)
- Service/Expense/Communication: ser_ticket, exp_claim, com_message_log

## Rules
- Stock and accounting are append-only ledgers (sto_stock_ledger, acc_ledger_entry). Balances are computed or cached from them, never edited by hand.
- Invoice numbers and IRN are immutable after issue. Corrections use credit/debit notes.
- GSP passwords and API keys are encrypted at rest and never returned by any API.
