import { round } from '@erp/shared';
import type { EinvoicePayload } from './gsp.adapter';

const n = (v: unknown) => Number(v ?? 0);
/** dd/mm/yyyy, as the e-invoice schema wants. */
export const einvoiceDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/** What a credit note's e-invoice is built from: the note, its lines, the customer and the invoice it reduces. */
export interface CreditNoteSource {
  docNo: string | null; docDate: Date; basic: unknown; cgstTotal: unknown; sgstTotal: unknown; igstTotal: unknown; total: unknown;
  party: { gstin: string | null; name: string; stateCode: string | null };
  lines: { seq: number; hsnCode: string | null; qty: unknown; rate: unknown; amount: unknown; gstRate: unknown; cgstAmount: unknown; sgstAmount: unknown; igstAmount: unknown }[];
  /** The sales invoice the note is against: the seller's GSTIN is the one it was issued under. */
  invoice: { docNo: string | null; docDate: Date; gstin: string };
}

/**
 * A credit note in the e-invoice schema shape (4c-1): document type CRN, the seller's GSTIN of the invoice it reduces,
 * the customer, the lines at the note's values and the preceding invoice in RefDtls. No e-way bill part: a credit
 * note moves no goods by itself. Pure, so the payload is unit-tested without a database.
 */
export function creditNotePayload(c: CreditNoteSource): EinvoicePayload {
  return {
    Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' },
    DocDtls: { Typ: 'CRN', No: c.docNo ?? '', Dt: einvoiceDate(c.docDate) },
    SellerDtls: { Gstin: c.invoice.gstin },
    BuyerDtls: { Gstin: c.party.gstin ?? '', LglNm: c.party.name, Pos: c.party.stateCode ?? '' },
    ItemList: c.lines.map((l) => ({
      SlNo: String(l.seq), HsnCd: l.hsnCode ?? '', Qty: n(l.qty), UnitPrice: n(l.rate), AssAmt: n(l.amount), GstRt: n(l.gstRate),
      IgstAmt: n(l.igstAmount), CgstAmt: n(l.cgstAmount), SgstAmt: n(l.sgstAmount), TotItemVal: round(n(l.amount) + n(l.igstAmount) + n(l.cgstAmount) + n(l.sgstAmount), 2),
    })),
    ValDtls: { AssVal: n(c.basic), CgstVal: n(c.cgstTotal), SgstVal: n(c.sgstTotal), IgstVal: n(c.igstTotal), RndOffAmt: 0, TotInvVal: n(c.total) },
    RefDtls: { PrecDocDtls: [{ InvNo: c.invoice.docNo ?? '', InvDt: einvoiceDate(c.invoice.docDate) }] },
  };
}
