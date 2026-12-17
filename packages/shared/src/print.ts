/**
 * Print layouts (Phase 6b): amounts in words, the tax table and totals of a printed document, and the company's print
 * profile (letterhead, bank details, logo). Pure functions, shared by the API and the web app and unit-tested in
 * apps/api/src/print/print.spec.ts.
 */
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

/** A whole number in words, in the Indian system: crore, lakh, thousand, hundred. */
export function numberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) throw new Error('A number of zero or more is expected');
  let left = Math.floor(n);
  if (left === 0) return 'Zero';
  const below100 = (x: number) => (x < 20 ? ONES[x] : [TENS[Math.floor(x / 10)], ONES[x % 10]].filter(Boolean).join(' '));
  const out: string[] = [];
  // Above 99 crore the crores are themselves a number: 1,00,00,00,000 is One Hundred Crore.
  const crore = Math.floor(left / 1e7);
  if (crore) out.push(numberToWords(crore), 'Crore');
  left %= 1e7;
  const lakh = Math.floor(left / 1e5);
  if (lakh) out.push(below100(lakh), 'Lakh');
  left %= 1e5;
  const thousand = Math.floor(left / 1000);
  if (thousand) out.push(below100(thousand), 'Thousand');
  left %= 1000;
  if (left >= 100) out.push(ONES[Math.floor(left / 100)], 'Hundred');
  if (left % 100) out.push(below100(left % 100));
  return out.join(' ');
}

/** An amount in words as invoices print it: "Rupees One Lakh Five Thousand and Fifty Paise Only". A negative amount starts with Minus. */
export function amountInWords(amount: number, currency = 'Rupees', fraction = 'Paise'): string {
  const paise = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(paise / 100);
  const rest = paise % 100;
  const words = `${currency} ${numberToWords(whole)}${rest ? ` and ${numberToWords(rest)} ${fraction}` : ''} Only`;
  return amount < 0 && paise ? `Minus ${words}` : words;
}

/** Money as printed: ₹1,23,456.00 (-₹500.00 below zero); another currency by its code: USD 1,200.00. */
export function printMoney(v: number | string | null | undefined, currency = 'INR'): string {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  const text = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 && /[1-9]/.test(text) ? '-' : ''}${currency === 'INR' ? '₹' : `${currency} `}${text}`;
}
/** A quantity as printed: up to four decimals, none added. */
export const printQty = (v: number | string | null | undefined): string => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 4 }));
/** A date as printed: 05-08-2026. */
export function printDate(v: string | Date | null | undefined): string {
  if (!v) return '';
  const [y, m, d] = (typeof v === 'string' ? v : v.toISOString()).slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}
/** A date and time as printed, in India's time: 05-08-2026 14:30. */
export function printDateTime(v: string | Date | null | undefined): string {
  if (!v) return '';
  const t = new Date(new Date(v).getTime() + 330 * 60_000).toISOString();
  return `${printDate(t)} ${t.slice(11, 16)}`;
}

// ---------------------------------------------------------------- tax table and totals

export interface PrintTaxLine { hsn: string; amount: number; gstRate: number; cgstAmount: number; sgstAmount: number; igstAmount: number; taxCategory?: string | null }
export interface PrintTaxRow { hsn: string; gstRate: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number }

/** The HSN-wise tax table of a GST invoice: one row per HSN or SAC code and rate, in order of the code. */
export function hsnTaxTable(lines: readonly PrintTaxLine[]): PrintTaxRow[] {
  const by = new Map<string, PrintTaxRow>();
  for (const l of lines) {
    const k = `${l.hsn}|${l.gstRate}`;
    const r = by.get(k) ?? { hsn: l.hsn, gstRate: l.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 };
    r.taxable = r2(r.taxable + l.amount);
    r.cgst = r2(r.cgst + l.cgstAmount);
    r.sgst = r2(r.sgst + l.sgstAmount);
    r.igst = r2(r.igst + l.igstAmount);
    r.tax = r2(r.cgst + r.sgst + r.igst);
    by.set(k, r);
  }
  return [...by.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.gstRate - b.gstRate);
}

export interface PrintTotals { taxable: number; nonTaxable?: number; cgst: number; sgst: number; igst: number; roundOff?: number; total: number }

/** The totals box of a taxed document: only the lines that have a figure, the grand total last. */
export function totalLines(t: PrintTotals, totalLabel = 'Grand total', currency = 'INR'): [string, string, boolean?][] {
  const money = (v: number) => printMoney(v, currency);
  const out: [string, string, boolean?][] = [['Taxable value', money(t.taxable)]];
  if (t.nonTaxable) out.push(['Value without GST (nil, exempt, zero-rated)', money(t.nonTaxable)]);
  if (t.cgst) out.push(['CGST', money(t.cgst)]);
  if (t.sgst) out.push(['SGST', money(t.sgst)]);
  if (t.igst) out.push(['IGST', money(t.igst)]);
  if (t.roundOff) out.push(['Round off', money(t.roundOff)]);
  out.push([totalLabel, money(t.total), true]);
  return out;
}

/** Whether the printed parts add up to the printed total (to the paisa). A document that does not is not printed. */
export const totalsAgree = (t: PrintTotals): boolean => Math.abs(r2(t.taxable + (t.nonTaxable ?? 0) + t.cgst + t.sgst + t.igst + (t.roundOff ?? 0)) - r2(t.total)) < 0.005;

// ---------------------------------------------------------------- print profile

/** What the company prints on every document (sys_print_profile): the letterhead, the bank details and the closing lines. */
export interface PrintProfile {
  legalName: string; address: string; phone: string; email: string; website: string; gstin: string; pan: string; cin: string;
  bankName: string; bankBranch: string; bankAccountName: string; bankAccountNo: string; bankIfsc: string;
  /** Printed under invoices, for example the jurisdiction line. */
  invoiceTerms: string; footer: string; signatory: string;
}
export const PRINT_PROFILE_FIELDS: readonly { key: keyof PrintProfile; label: string; max: number; long?: boolean; hint?: string }[] = [
  { key: 'legalName', label: 'Legal name', max: 150, hint: 'Blank: the company name' },
  { key: 'address', label: 'Registered address', max: 400, long: true, hint: 'A document prints its branch\'s address when the branch has one' },
  { key: 'phone', label: 'Phone', max: 60 }, { key: 'email', label: 'Email', max: 120 }, { key: 'website', label: 'Website', max: 120 },
  { key: 'gstin', label: 'GSTIN', max: 15, hint: 'Used when a branch has none' }, { key: 'pan', label: 'PAN', max: 10 }, { key: 'cin', label: 'CIN', max: 21 },
  { key: 'bankName', label: 'Bank', max: 100 }, { key: 'bankBranch', label: 'Bank branch', max: 100 }, { key: 'bankAccountName', label: 'Account name', max: 150 },
  { key: 'bankAccountNo', label: 'Account number', max: 34 }, { key: 'bankIfsc', label: 'IFSC', max: 11 },
  { key: 'invoiceTerms', label: 'Terms printed on invoices', max: 1500, long: true }, { key: 'footer', label: 'Footer line', max: 200 }, { key: 'signatory', label: 'Signature line', max: 100, hint: 'Blank: Authorised signatory' },
];
export const EMPTY_PRINT_PROFILE = Object.fromEntries(PRINT_PROFILE_FIELDS.map((f) => [f.key, ''])) as unknown as PrintProfile;

/** The largest logo file, in bytes. */
export const LOGO_MAX_BYTES = 300 * 1024;

/** Problems of a print profile by field; none when empty. */
export function printProfileProblems(p: Partial<PrintProfile>): { field: string; message: string }[] {
  const out: { field: string; message: string }[] = [];
  for (const f of PRINT_PROFILE_FIELDS) if ((p[f.key] ?? '').length > f.max) out.push({ field: f.key, message: `At most ${f.max} characters` });
  const is = (key: keyof PrintProfile, re: RegExp, message: string) => { const v = (p[key] ?? '').trim(); if (v && !re.test(v.toUpperCase())) out.push({ field: key, message }); };
  is('gstin', /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'A GSTIN has 15 characters, for example 24AAACS1234F1Z5');
  is('pan', /^[A-Z]{5}\d{4}[A-Z]$/, 'A PAN has 5 letters, 4 digits and a letter');
  is('bankIfsc', /^[A-Z]{4}0[A-Z\d]{6}$/, 'An IFSC has 4 letters, a zero and 6 characters');
  is('email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Not an email address');
  return out;
}

/**
 * Documents with a printed layout: the path segment of GET /print/<doc>/:id and the resource whose `.print` key it
 * needs. Expense claims print under their own kind.
 */
export const PRINT_DOCS = {
  quotations: 'sal.quotation', proformas: 'sal.proforma', orders: 'ord.order', invoices: 'dis.invoice', challans: 'dis.challan', 'gate-passes': 'sto.gate_pass', 'purchase-orders': 'pur.po',
  grn: 'sto.grn', 'qc-inward': 'qc.inward', issues: 'sto.issue', receipts: 'acc.receipt', payments: 'acc.payment', notes: 'acc.note', 'vendor-bills': 'acc.vendor_bill', journals: 'acc.journal',
  indents: 'pur.indent', requisitions: 'sto.requisition', 'job-cards': 'prd.jobcard', 'production-orders': 'prd.order', 'cheque-returns': 'acc.cheque_return',
  'service-requests': 'ser.service_request', repairs: 'ser.repair_jobcard', 'sales-returns': 'ser.sales_return',
  'cash-vouchers': 'exp.cash_voucher', 'petrol-bills': 'exp.petrol_bill', 'ta-bills': 'exp.ta_bill', 'tour-advances': 'exp.tour_advance',
} as const;
export type PrintDocKey = keyof typeof PRINT_DOCS;
