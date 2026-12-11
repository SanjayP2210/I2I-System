/**
 * The one line-tax rule of every sales document: quotation, proforma, order and invoice (01_DECISIONS #41). Each
 * document's service and screen calls lineTax for a line and lineTaxTotals for the document, so the same lines give
 * the same totals on every document.
 */
import { DocTotals, LineInput, LineTotals, lineTotals, round } from './sales';
import { categoryGstRate, DEFAULT_TAX_CATEGORY, isTaxCategory, TaxCategory } from './tax-category';

/** A line with its tax category (the item's override, else the HSN/SAC code's: effectiveTaxCategory). Absent means Taxable. */
export interface TaxedLineInput extends LineInput { taxCategory?: TaxCategory | string | null }
export interface TaxedLine extends LineTotals {
  taxCategory: TaxCategory;
  /** The GST rate the line carries: the slab rate when Taxable, 0 for every other category. */
  gstRate: number;
}
export interface TaxedDocTotals extends DocTotals {
  /** Value of the nil-rated, exempt, non-GST and zero-rated lines (0% GST), kept apart from taxableTotal. */
  nonTaxableTotal: number;
}

const categoryOf = (c: unknown): TaxCategory => (isTaxCategory(c) ? c : DEFAULT_TAX_CATEGORY);

/** One line: its category, the GST rate that category allows, and its money (lineTotals at that rate). */
export function lineTax(l: TaxedLineInput, intraState: boolean): TaxedLine {
  const taxCategory = categoryOf(l.taxCategory);
  const gstRate = categoryGstRate(taxCategory, l.gstRate);
  return { ...lineTotals({ ...l, gstRate }, intraState), taxCategory, gstRate };
}

/**
 * Document totals from lineTax: tax per line (CGST and SGST within the state, IGST across), the value of lines that
 * are not Taxable in nonTaxableTotal and not in taxableTotal; the grand total includes both.
 */
export function lineTaxTotals(lines: TaxedLineInput[], intraState: boolean): TaxedDocTotals {
  const t = { subTotal: 0, amount: 0, nonTaxableTotal: 0, cgstTotal: 0, sgstTotal: 0, igstTotal: 0 };
  for (const l of lines) {
    const x = lineTax(l, intraState);
    t.subTotal += round(l.qty * l.listRate, 2);
    t.amount += x.amount;
    if (x.taxCategory !== 'TAXABLE') t.nonTaxableTotal += x.amount;
    t.cgstTotal += x.cgstAmount; t.sgstTotal += x.sgstAmount; t.igstTotal += x.igstAmount;
  }
  const subTotal = round(t.subTotal, 2), amount = round(t.amount, 2), nonTaxableTotal = round(t.nonTaxableTotal, 2);
  const cgstTotal = round(t.cgstTotal, 2), sgstTotal = round(t.sgstTotal, 2), igstTotal = round(t.igstTotal, 2);
  const taxTotal = round(cgstTotal + sgstTotal + igstTotal, 2);
  return {
    subTotal, discountTotal: round(subTotal - amount, 2), taxableTotal: round(amount - nonTaxableTotal, 2), nonTaxableTotal,
    cgstTotal, sgstTotal, igstTotal, taxTotal, grandTotal: round(amount + taxTotal, 2),
  };
}
