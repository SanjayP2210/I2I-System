/**
 * GST tax category (01_DECISIONS #41). It sits on the HSN/SAC code, and an item may override it. A line that is not
 * TAXABLE carries 0% GST whatever the code's slab, and its value is reported apart from the taxable value (GSTR-1
 * Table 8 for nil rated, exempt and non-GST; Table 6 for zero-rated supplies, here under LUT without IGST).
 */
export const TAX_CATEGORIES = {
  TAXABLE: 'Taxable',
  NIL_RATED: 'Nil rated',
  EXEMPT: 'Exempt',
  NON_GST: 'Non-GST',
  ZERO_RATED: 'Zero-rated (export or SEZ, under LUT)',
} as const;
export type TaxCategory = keyof typeof TAX_CATEGORIES;
export const TAX_CATEGORY_CODES = Object.keys(TAX_CATEGORIES) as TaxCategory[];
export const DEFAULT_TAX_CATEGORY: TaxCategory = 'TAXABLE';

export const isTaxCategory = (v: unknown): v is TaxCategory => typeof v === 'string' && (TAX_CATEGORY_CODES as string[]).includes(v);

/** The category a line takes: the item's override when set, else its HSN/SAC code's, else Taxable. */
export function effectiveTaxCategory(hsnCategory?: string | null, itemOverride?: string | null): TaxCategory {
  if (isTaxCategory(itemOverride)) return itemOverride;
  return isTaxCategory(hsnCategory) ? hsnCategory : DEFAULT_TAX_CATEGORY;
}

/** The GST rate a line carries: the slab rate for a taxable line, 0 for every other category. */
export const categoryGstRate = (category: TaxCategory, slabRate: number) => (category === 'TAXABLE' ? slabRate : 0);
