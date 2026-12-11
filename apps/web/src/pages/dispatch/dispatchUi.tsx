import { INVOICE_STATUS_LABEL, INVOICE_TYPES, InvoiceType, TAX_CATEGORIES } from '@erp/shared';
import { Badge } from '@/components/ui';
import { InvoiceStatusCode, TaxCategoryCode } from '@/lib/types';

const TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral' } as const;

/** Status as a coloured badge with its word (13: never colour alone). */
export const InvoiceStatusBadge = ({ status }: { status: InvoiceStatusCode }) => <Badge tone={TONE[status]}>{INVOICE_STATUS_LABEL[status]}</Badge>;
export const invoiceTypeName = (code: string) => INVOICE_TYPES[code as InvoiceType]?.name ?? code;
/** Tax category (01 #41): plain text for Taxable, a badge for the 0% categories so they stand out on the lines. */
export const TaxCategoryText = ({ category }: { category: TaxCategoryCode }) =>
  category === 'TAXABLE' ? <span>{TAX_CATEGORIES.TAXABLE}</span> : <Badge tone="info">{TAX_CATEGORIES[category]}</Badge>;
