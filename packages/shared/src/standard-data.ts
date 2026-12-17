/**
 * Standard data every company starts with: public, generic reference data only, never client data.
 * New companies get it from provisionStandardData (apps/api/src/masters/standard-data.ts); companies that existed
 * before got it from migration phase1_masters. A company may add to it, rename it, or deactivate what it does not use.
 */

/** The country every company starts with. */
export const STANDARD_COUNTRY = { code: 'IN', name: 'India' } as const;

/**
 * States and union territories with their GST state codes (the first two digits of a GSTIN). 97 is "Other Territory"
 * for supplies outside any state. Retired codes are left out: 25 (Daman and Diu, merged into 26 in 2020) and
 * 28 (Andhra Pradesh before 2014; today 37).
 */
export const STANDARD_STATES: readonly { code: string; name: string; gstStateCode: string }[] = [
  { code: 'JK', name: 'Jammu and Kashmir', gstStateCode: '01' },
  { code: 'HP', name: 'Himachal Pradesh', gstStateCode: '02' },
  { code: 'PB', name: 'Punjab', gstStateCode: '03' },
  { code: 'CH', name: 'Chandigarh', gstStateCode: '04' },
  { code: 'UK', name: 'Uttarakhand', gstStateCode: '05' },
  { code: 'HR', name: 'Haryana', gstStateCode: '06' },
  { code: 'DL', name: 'Delhi', gstStateCode: '07' },
  { code: 'RJ', name: 'Rajasthan', gstStateCode: '08' },
  { code: 'UP', name: 'Uttar Pradesh', gstStateCode: '09' },
  { code: 'BR', name: 'Bihar', gstStateCode: '10' },
  { code: 'SK', name: 'Sikkim', gstStateCode: '11' },
  { code: 'AR', name: 'Arunachal Pradesh', gstStateCode: '12' },
  { code: 'NL', name: 'Nagaland', gstStateCode: '13' },
  { code: 'MN', name: 'Manipur', gstStateCode: '14' },
  { code: 'MZ', name: 'Mizoram', gstStateCode: '15' },
  { code: 'TR', name: 'Tripura', gstStateCode: '16' },
  { code: 'ML', name: 'Meghalaya', gstStateCode: '17' },
  { code: 'AS', name: 'Assam', gstStateCode: '18' },
  { code: 'WB', name: 'West Bengal', gstStateCode: '19' },
  { code: 'JH', name: 'Jharkhand', gstStateCode: '20' },
  { code: 'OD', name: 'Odisha', gstStateCode: '21' },
  { code: 'CG', name: 'Chhattisgarh', gstStateCode: '22' },
  { code: 'MP', name: 'Madhya Pradesh', gstStateCode: '23' },
  { code: 'GJ', name: 'Gujarat', gstStateCode: '24' },
  { code: 'DH', name: 'Dadra and Nagar Haveli and Daman and Diu', gstStateCode: '26' },
  { code: 'MH', name: 'Maharashtra', gstStateCode: '27' },
  { code: 'KA', name: 'Karnataka', gstStateCode: '29' },
  { code: 'GA', name: 'Goa', gstStateCode: '30' },
  { code: 'LD', name: 'Lakshadweep', gstStateCode: '31' },
  { code: 'KL', name: 'Kerala', gstStateCode: '32' },
  { code: 'TN', name: 'Tamil Nadu', gstStateCode: '33' },
  { code: 'PY', name: 'Puducherry', gstStateCode: '34' },
  { code: 'AN', name: 'Andaman and Nicobar Islands', gstStateCode: '35' },
  { code: 'TS', name: 'Telangana', gstStateCode: '36' },
  { code: 'AP', name: 'Andhra Pradesh', gstStateCode: '37' },
  { code: 'LA', name: 'Ladakh', gstStateCode: '38' },
  { code: 'OT', name: 'Other Territory', gstStateCode: '97' },
];

/**
 * Common currencies. Exchange rates are business data, so none is seeded: each company enters its own
 * (INR, the home currency, is 1).
 */
export const STANDARD_CURRENCIES: readonly { code: string; name: string; symbol: string }[] = [
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'GBP', name: 'Pound Sterling', symbol: '£' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: 'CN¥' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$' },
];
export const HOME_CURRENCY = 'INR';

/** Common units, coded as GST UQC (unit quantity codes used on e-invoices and e-way bills). */
export const STANDARD_UOMS: readonly { code: string; name: string }[] = [
  { code: 'NOS', name: 'Numbers' },
  { code: 'PCS', name: 'Pieces' },
  { code: 'SET', name: 'Sets' },
  { code: 'PRS', name: 'Pairs' },
  { code: 'DOZ', name: 'Dozens' },
  { code: 'UNT', name: 'Units' },
  { code: 'KGS', name: 'Kilograms' },
  { code: 'GMS', name: 'Grams' },
  { code: 'MTS', name: 'Metric tonnes' },
  { code: 'LTR', name: 'Litres' },
  { code: 'MLT', name: 'Millilitres' },
  { code: 'MTR', name: 'Metres' },
  { code: 'CMS', name: 'Centimetres' },
  { code: 'SQM', name: 'Square metres' },
  { code: 'CBM', name: 'Cubic metres' },
  { code: 'BOX', name: 'Boxes' },
  { code: 'ROL', name: 'Rolls' },
  { code: 'OTH', name: 'Others' },
];

/**
 * GST rate slabs (total rate; intra-state it splits into equal CGST and SGST, inter-state it is IGST). The slabs in
 * force since 22 September 2025 are active; 12% and 28%, retired on that date, are kept inactive for older records.
 * Rates are statutory, so they are standard data maintained by the vendor through migrations (01_DECISIONS #37):
 * companies cannot change a standard slab, only deactivate or reactivate it (28% still applies to some tobacco goods),
 * and they may add their own slabs for other special rates (for example concessional or notified rates).
 */
/** The date GST began: the earliest rate date of an HSN/SAC code. */
export const GST_START_DATE = '2017-07-01';
export const STANDARD_GST_RATES: readonly { code: string; name: string; rate: string; isActive: boolean; effectiveFrom?: string; effectiveTo?: string }[] = [
  { code: 'GST0', name: 'Nil rated (0%)', rate: '0', isActive: true },
  { code: 'GST0.25', name: 'GST 0.25%', rate: '0.25', isActive: true },
  { code: 'GST3', name: 'GST 3%', rate: '3', isActive: true },
  { code: 'GST5', name: 'GST 5%', rate: '5', isActive: true },
  { code: 'GST18', name: 'GST 18%', rate: '18', isActive: true },
  { code: 'GST40', name: 'GST 40%', rate: '40', isActive: true, effectiveFrom: '2025-09-22' },
  { code: 'GST12', name: 'GST 12% (retired)', rate: '12', isActive: false, effectiveTo: '2025-09-21' },
  { code: 'GST28', name: 'GST 28% (retired)', rate: '28', isActive: false, effectiveTo: '2025-09-21' },
];

/** CGST and SGST are half the total rate each; IGST is the total. Rates are strings (exact decimals). */
export function splitGst(rate: string): { cgst: string; sgst: string; igst: string } {
  const [i, f = ''] = rate.split('.');
  // Halve exactly in hundredths of a per cent, then of a hundredth (0.25 -> 0.125): at most 4 decimals.
  const tenThousandths = Number(i) * 10000 + Number((f + '0000').slice(0, 4));
  const half = tenThousandths / 2;
  const fmt = (n: number) => (n / 10000).toFixed(4).replace(/\.?0+$/, '');
  return { cgst: fmt(half), sgst: fmt(half), igst: fmt(tenThousandths) };
}

/**
 * Sales regions every company starts with: the states and union territories ("Other Territory" is a GST code, not a
 * place). Only an Admin adds, renames or deactivates them to start with.
 */
export const STANDARD_REGIONS: readonly string[] = STANDARD_STATES.filter((s) => s.code !== 'OT').map((s) => s.name);

/** A short neutral list of industries. */
export const STANDARD_INDUSTRIES: readonly string[] = [
  'Agriculture', 'Automotive', 'Chemicals', 'Construction', 'Electrical and electronics', 'Energy', 'Engineering', 'Food and beverages',
  'Healthcare', 'Metals', 'Packaging', 'Paper', 'Pharmaceuticals', 'Plastics and rubber', 'Textiles', 'Trading', 'Other',
];

/** A region or industry name as it is stored: no spaces around it, one space between words. */
export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim();
/**
 * Two names with the same key are one region or industry: they differ only in case or spacing. Saving and importing
 * compare by it, as migration region_industry_masters did when it merged the free-text values.
 */
export const nameKey = (name: string): string => cleanName(name).toLowerCase();

/** Payment-term triggers (03_DATABASE mst_payment_term.trigger): when the balance days start counting. */
export const PAYMENT_TRIGGERS = ['ORDER', 'DISPATCH', 'DELIVERY', 'INVOICE'] as const;
export type PaymentTrigger = (typeof PAYMENT_TRIGGERS)[number];
