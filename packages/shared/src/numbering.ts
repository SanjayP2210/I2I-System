/**
 * Document number patterns (06_FLOWS "Number series"). Tokens: {T} the company's short code, {B} the branch code,
 * {FY} the financial-year code (for example 2627), {N:5} the running number padded to 5 digits. Numbers restart every
 * financial year. Invoice series run per GSTIN registration; every other series per branch ({B} may tell branches apart).
 */
export const DEFAULT_SERIES: Readonly<Record<string, string>> = {
  VR: '{T}/VR/{N:4}/{FY}',
  // Inquiries (5f), per branch like visit reports.
  INQ: '{T}/INQ/{N:4}/{FY}',
  // Quotation, proforma and order carry the branch code {B} by default: their series run per branch, so the code
  // tells two branches' numbers apart. Invoices never carry it (one series per GSTIN).
  QT: '{T}/{B}/QT/{N:5}/{FY}',
  PRO: '{T}/{B}/PRO/{N:4}/{FY}',
  // New orders use OP; OB is only the status of imported legacy orders (01_DECISIONS #15).
  OP: '{T}/{B}/OP/{N:5}/{FY}',
  // Production orders run per branch too, so they carry {B} like orders.
  PROD: '{T}/{B}/PROD/{N:5}/{FY}',
  // Indents and requisitions run per branch (3b), so they carry {B} like production orders.
  IND: '{T}/{B}/IND/{N:5}/{FY}',
  REQ: '{T}/{B}/REQ/{N:5}/{FY}',
  // Purchase orders run per branch (3c), so they carry {B} like indents.
  POI: '{T}/{B}/G/POI/{FY}/{N:4}',
  // GRNs run per branch (3d), with the financial year before the serial as in the legacy system.
  GR: '{T}/{B}/GR/{FY}/{N:5}',
  // QC inward (GAM) and rejection memos run per branch (3e), so they carry {B}.
  QC: '{T}/{B}/QC/{N:5}/{FY}',
  RJM: '{T}/{B}/RJM/{N:5}/{FY}',
  // Daily inspections run per branch (3f-2).
  DI: '{T}/{B}/DI/{N:5}/{FY}',
  RJC: '{T}/RJC/{N:5}/{FY}',
  SR: '{T}/SR/{N:5}/{FY}',
  // Staff expense claims (5h), per branch.
  EXP: '{T}/{B}/EXP/{N:5}/{FY}',
  // Bulk messages (5g), per branch.
  BM: '{T}/{B}/BM/{N:5}/{FY}',
  // Free replacement requests (5b), per branch like service requests.
  FR: '{T}/FR/{N:5}/{FY}',
  DC: '{T}/DC/{N:5}/{FY}',
  SRT: '{T}/SRT/{N:5}/{FY}',
  // Stores documents (Phase 3a) run per branch, so they carry {B}.
  OS: '{T}/{B}/OS/{N:5}/{FY}',
  ISP: '{T}/{B}/ISP/{N:5}/{FY}',
  // Manufacturing job cards run per branch (3f-1).
  JC: '{T}/{B}/JC/{N:5}/{FY}',
  IR: '{T}/{B}/IR/{N:5}/{FY}',
  PR: '{T}/{B}/PR/{N:5}/{FY}',
  AD: '{T}/{B}/AD/{N:5}/{FY}',
  // Accounting vouchers (Phase 4a) run per branch: receipts and journals. A sales voucher takes the invoice's number.
  RCT: '{T}/{B}/RCT/{N:5}/{FY}',
  JV: '{T}/{B}/JV/{N:5}/{FY}',
  // 4b: purchase bills, vendor payments, debit and credit notes and opening balances, per branch.
  PB: '{T}/{B}/PB/{N:5}/{FY}',
  PMT: '{T}/{B}/PMT/{N:5}/{FY}',
  DN: '{T}/{B}/DN/{N:5}/{FY}',
  CRN: '{T}/{B}/CRN/{N:5}/{FY}',
  // OB is a legacy order status, never a series: opening balances use OPB.
  OPB: '{T}/{B}/OPB/{N:5}/{FY}',
  // Cheque returns (Phase 6 follow-up), per branch.
  CQR: '{T}/{B}/CQR/{N:5}/{FY}',
  // Each company sets these in Settings (01_DECISIONS #31). The defaults are neutral: no company code, and invoice
  // numbers stay within the 16 characters GST allows.
  INV: 'INV/{FY}/{N:4}',
  SINV: 'SINV/{FY}/{N:4}',
  FOC: 'FOC/{FY}/{N:4}',
  RGP: 'RGP/{FY}/{N:5}',
  NGP: 'NGP/{FY}/{N:5}',
};

/** What each series numbers, for the Number Series page. */
export const SERIES_LABELS: Readonly<Record<string, string>> = {
  VR: 'Visit report', INQ: 'Inquiry', BM: 'Bulk message', EXP: 'Staff expense claim', QT: 'Quotation', PRO: 'Proforma invoice', OP: 'Order', PROD: 'Production order', IND: 'Indent', REQ: 'Requisition',
  POI: 'Purchase order', GR: 'Goods receipt note', QC: 'QC inward (GAM)', RJM: 'Rejection memo', DI: 'Daily inspection',RJC: 'Repair job card', SR: 'Service request', FR: 'Free replacement request',
  DC: 'Dispatch challan', SRT: 'Sales return', INV: 'Goods invoice', SINV: 'Service invoice', FOC: 'Free replacement invoice',
  RGP: 'Returnable gate pass', NGP: 'Non-returnable gate pass',
  OS: 'Opening stock', ISP: 'Issue for production', IR: 'Issue return', PR: 'Production return', AD: 'Stock journal', JC: 'Manufacturing job card',
  RCT: 'Receipt', JV: 'Journal voucher', PB: 'Purchase bill', PMT: 'Vendor payment', DN: 'Debit note', CRN: 'Credit note', OPB: 'Opening balance', CQR: 'Cheque return',
};

/**
 * When a series starts again at 1. FY: every financial year (each year has its own series). CONTINUE: never; a new
 * year's series carries on from the last number of the year before.
 */
export const RESTART_RULES = { FY: 'Every financial year', CONTINUE: 'Never: carry on from last year' } as const;
export type RestartRule = keyof typeof RESTART_RULES;
export const isRestartRule = (v: unknown): v is RestartRule => v === 'FY' || v === 'CONTINUE';

/** The padding of a pattern's running number ({N:5} gives 5). */
export const patternPadding = (pattern: string): number => Number(/\{N:(\d)\}/.exec(pattern)?.[1] ?? 1);
/** The pattern with its running number as a bare {N}, as the Number Series page edits it. */
export const patternPrefix = (pattern: string): string => pattern.replace(/\{N:\d\}/, '{N}');
/** Puts the padding back: '{T}/QT/{N}/{FY}' and 5 give '{T}/QT/{N:5}/{FY}'. */
export const withPadding = (prefix: string, padding: number): string => prefix.trim().replace('{N}', `{N:${padding}}`);

/** Series a company may re-pattern in Settings, with the label shown there. */
export const CONFIGURABLE_SERIES = {
  INV: 'Goods invoice (GST tax and OGS)',
  SINV: 'Service invoice',
  FOC: 'Free replacement invoice',
  RGP: 'Returnable gate pass',
  NGP: 'Non-returnable gate pass',
} as const;
export type ConfigurableSeries = keyof typeof CONFIGURABLE_SERIES;
export const isConfigurableSeries = (docType: string): docType is ConfigurableSeries =>
  Object.prototype.hasOwnProperty.call(CONFIGURABLE_SERIES, docType);

/** GST invoice numbers: at most 16 characters of letters, digits, "-" and "/" (CGST Rules, rule 46). */
export const INVOICE_SERIES: readonly ConfigurableSeries[] = ['INV', 'SINV', 'FOC'];

/**
 * Invoice numbers run in one series per GSTIN registration and financial year (01_DECISIONS #36): branches that
 * share a GSTIN share each invoice series; a branch with its own GSTIN has its own. Every other series is per branch.
 */
export const isInvoiceSeries = (docType: string): boolean => (INVOICE_SERIES as readonly string[]).includes(docType);
export const GST_INVOICE_NO_MAX = 16;

/** Pure formatter: fills the tokens of a pattern. */
export function formatDocNo(pattern: string, ctx: { tenant: string; fy: string; no: number; branch?: string }): string {
  return pattern
    .replace('{T}', ctx.tenant)
    .replace('{B}', ctx.branch ?? '')
    .replace('{FY}', ctx.fy)
    .replace(/\{N:(\d)\}/, (_m, w) => String(ctx.no).padStart(Number(w), '0'));
}

/** The pattern a company uses for a document type: its own setting for the configurable series, else the default. */
export function seriesPattern(docType: string, settings?: { numberPatterns?: Partial<Record<string, string>> } | null): string | undefined {
  const own = isConfigurableSeries(docType) ? settings?.numberPatterns?.[docType]?.trim() : undefined;
  return own || DEFAULT_SERIES[docType];
}

/** The longest number a pattern can give within its padding, e.g. INV/2627/9999. */
export function longestDocNo(pattern: string, tenantCode: string, branchCode = ''): string {
  const width = Number(/\{N:(\d)\}/.exec(pattern)?.[1] ?? 1);
  return formatDocNo(pattern, { tenant: tenantCode, fy: '2627', no: 10 ** width - 1, branch: branchCode });
}

/**
 * Why a pattern cannot be used for this series, or null if it can. branchCode: the company's longest branch code,
 * so the GST length check holds for every branch.
 */
export function invalidSeriesPattern(docType: string, pattern: string, tenantCode: string, branchCode = '', restart: RestartRule = 'FY'): string | null {
  const p = pattern.trim();
  if (!p) return 'Enter a pattern';
  if (p.length > 40) return 'At most 40 characters';
  const count = (re: RegExp) => (p.match(re) ?? []).length;
  if (count(/\{N:[1-9]\}/g) !== 1 || count(/\{N/g) !== 1) return 'Must contain the running number once, for example {N:4}';
  if (restart === 'FY' && count(/\{FY\}/g) !== 1) return 'Must contain {FY} once: numbers restart every financial year';
  if (count(/\{FY\}/g) > 1) return '{FY} may appear at most once';
  if (count(/\{T\}/g) > 1) return '{T} may appear at most once';
  if (count(/\{B\}/g) > 1) return '{B} may appear at most once';
  if (isInvoiceSeries(docType) && count(/\{B\}/g)) {
    return 'An invoice series is shared by every branch on the same GSTIN, so it cannot contain the branch code {B}';
  }
  const literal = p.replace(/\{N:[1-9]\}|\{FY\}|\{T\}|\{B\}/g, '');
  if (/[{}]/.test(literal)) return 'Unknown token: use only {T}, {B}, {FY} and {N:digits}';
  if (!/^[A-Za-z0-9/-]*$/.test(literal)) return 'Use only letters, digits, "/" and "-"';
  if ((INVOICE_SERIES as readonly string[]).includes(docType)) {
    const longest = longestDocNo(p, tenantCode, branchCode);
    if (longest.length > GST_INVOICE_NO_MAX) {
      return `GST allows at most ${GST_INVOICE_NO_MAX} characters in an invoice number; ${longest} has ${longest.length}`;
    }
  }
  return null;
}
