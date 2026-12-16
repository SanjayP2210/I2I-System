/**
 * After-sales documents of Phase 5 (12 Sales 5.1, 12 Stores "Repairing Job Card", 10 "Sales Return"): the rules the API
 * enforces and the web forms show.
 */
import { WARRANTY_STATUSES, WarrantyStatus } from './service';
import { ORDER_STATUSES, OrderStatus } from './statuses';

// ---------------------------------------------------------------- free replacement (5b)

export const FREE_REPLACEMENT_DOC = { docType: 'ser.free_replacement', series: 'FR', label: 'Free replacement request' } as const;

/** FR Type (12 Sales 5.1): a fault under warranty, or an additional supply free of cost. */
export const FR_TYPES = { WARRANTY: 'Under warranty fault', ADDITIONAL: 'Additional supply free of cost' } as const;
export type FrType = keyof typeof FR_TYPES;
export const FR_TYPE_CODES = Object.keys(FR_TYPES) as FrType[];

/** Draft, submitted, authorised (its free-replacement order is made), rejected, cancelled. */
export const FR_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type FrStatus = (typeof FR_STATUSES)[number];
export const FR_STATUS_LABEL: Record<FrStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised', RJ: 'Rejected', CN: 'Cancelled' };

/**
 * Why a line is refused, or null. A warranty fault needs the goods in warranty on the request date (the serial's
 * warranty, or the invoice date plus the item's months for goods without a serial); additional supply needs none.
 */
export function frWarrantyRefusal(type: FrType, what: string, warranty: WarrantyStatus): string | null {
  if (type !== 'WARRANTY' || warranty === 'IN_WARRANTY') return null;
  const is = warranty === 'UNKNOWN' ? 'has no known warranty' : `is ${WARRANTY_STATUSES[warranty].toLowerCase()}`;
  return `${what} ${is} on the request date: only goods in warranty are replaced free (choose Additional supply free of cost, or a chargeable repair)`;
}

/** Quantity of an invoiced item still free to take back or replace: invoiced less what other live documents hold. */
export function frQtyRefusal(qty: number, invoiced: number, held: number, what: string): string | null {
  if (!(qty > 0)) return 'Enter a positive quantity';
  const left = Math.max(0, Math.round((invoiced - held) * 10_000) / 10_000);
  return qty > left ? `Only ${left} of ${what} on the invoice is left` : null;
}

/** An authorised request is cancelled only once its order is cancelled (the goods are not going out). */
export function frCancelRefusal(status: FrStatus, order: { docNo: string; status: string } | null): string | null {
  if (status !== 'AU' || !order || order.status === 'X') return null;
  return `Order ${order.docNo} is ${ORDER_STATUSES[order.status as OrderStatus] ?? order.status}: cancel the order first`;
}

/** The discount of every line of a free order: the goods show their rate and cost the customer nothing. */
export const FREE_ORDER_DISC_PCT = 100;
