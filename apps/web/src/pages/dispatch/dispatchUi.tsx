import { CHALLAN_STATUS_LABEL, CHALLAN_TYPES, ChallanType, EINVOICE_STATUSES, INVOICE_STATUS_LABEL, INVOICE_TYPES, InvoiceType, TAX_CATEGORIES } from '@erp/shared';
import { Badge } from '@/components/ui';
import { ChallanStatusCode, EinvoiceStatusCode, InvoiceStatusCode, TaxCategoryCode } from '@/lib/types';

const TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral' } as const;

/** Status as a coloured badge with its word (13: never colour alone). */
export const InvoiceStatusBadge = ({ status }: { status: InvoiceStatusCode }) => <Badge tone={TONE[status]}>{INVOICE_STATUS_LABEL[status]}</Badge>;
export const invoiceTypeName = (code: string) => INVOICE_TYPES[code as InvoiceType]?.name ?? code;
/** Tax category (01 #41): plain text for Taxable, a badge for the 0% categories so they stand out on the lines. */
export const TaxCategoryText = ({ category }: { category: TaxCategoryCode }) =>
  category === 'TAXABLE' ? <span>{TAX_CATEGORIES.TAXABLE}</span> : <Badge tone="info">{TAX_CATEGORIES[category]}</Badge>;

const CHALLAN_TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral' } as const;
export const ChallanStatusBadge = ({ status }: { status: ChallanStatusCode }) => <Badge tone={CHALLAN_TONE[status]}>{CHALLAN_STATUS_LABEL[status]}</Badge>;
export const challanTypeName = (code: string) => CHALLAN_TYPES[code as ChallanType] ?? code;

const EINVOICE_TONE = { NOT_REQUIRED: 'neutral', PENDING: 'warning', GENERATED: 'success', FAILED: 'danger', CANCEL_PENDING: 'warning', CANCELLED: 'neutral', CANCEL_FAILED: 'danger' } as const;
/** E-invoice state of an invoice as a badge with its words. */
export const EinvoiceBadge = ({ status }: { status: EinvoiceStatusCode }) => <Badge tone={EINVOICE_TONE[status]}>{EINVOICE_STATUSES[status]}</Badge>;
