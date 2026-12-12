/** Raised after the commit when an invoice is issued (approved and numbered) (04 Events): AccountsModule posts the receivable. */
export { INVOICE_ISSUED } from '@erp/shared';
export interface InvoiceIssuedEvent { tenantId: string; invoiceId: string; docNo: string; orderId: string; branchId: string; gstin: string; invoiceTotal: string; issuedBy: string }
