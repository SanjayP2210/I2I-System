/**
 * The TDS return as the text file for Form 26Q (TDS on payments other than salary, to residents): a regular statement
 * for one quarter, in the caret-separated record layout the Return Preparation Utility (RPU) of NSDL (Protean) writes
 * and the File Validation Utility (FVU) reads. Pure functions, shared by the API and the web app and unit-tested in
 * apps/api/src/accounts/tds-return.spec.ts.
 *
 * THE LAYOUT IS WRITTEN FROM THE PUBLISHED RECORD STRUCTURE AS BEST KNOWN, NOT YET PASSED THROUGH THE FVU. Every field
 * of every record is named in TDS_26Q_LAYOUT, in file order, and a value is given by field name, so a position that
 * the FVU reports wrong is changed in that one table. What is least sure is listed in docs/04 (TDS return) and in the
 * hand-over note of the slice that built this: the field count and order of the batch header, whether the section code
 * sits in the challan record, the deductee record or both, the financial year format, the deductor type codes and the
 * state codes (the RPU's own, not the GST ones).
 *
 * A file has one file header (FH), one batch header (BH), then for each challan a challan record (CD) followed by the
 * deductee records (DD) whose tax it paid. Every record starts with its line number and its type.
 */
import type { TdsChallanRef, TdsReturnRow } from './payables';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------- quarters

export const TDS_QUARTERS = { Q1: 'April to June', Q2: 'July to September', Q3: 'October to December', Q4: 'January to March' } as const;
export type TdsQuarter = keyof typeof TDS_QUARTERS;
export const TDS_QUARTER_CODES = Object.keys(TDS_QUARTERS) as TdsQuarter[];

/** First and last day (YYYY-MM-DD) of a quarter of the financial year that starts on `fyStart`: Q1 is the year's first three months. */
export function tdsQuarterWindow(fyStart: string, q: TdsQuarter): { from: string; to: string } {
  const [y, m] = fyStart.slice(0, 7).split('-').map(Number);
  const i = TDS_QUARTER_CODES.indexOf(q);
  return {
    from: new Date(Date.UTC(y, m - 1 + 3 * i, 1)).toISOString().slice(0, 10),
    to: new Date(Date.UTC(y, m - 1 + 3 * i + 3, 0)).toISOString().slice(0, 10),
  };
}

// ---------------------------------------------------------------- the deductor (company settings)

export const TAN_PATTERN = /^[A-Z]{4}\d{5}[A-Z]$/;
export const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;

/** What kind of deductor the company is, as the RPU codes it. */
export const DEDUCTOR_TYPES = {
  K: 'Company', M: 'Branch or division of a company', F: 'Firm', Q: 'Individual or HUF', P: 'Association of persons', T: 'Association of persons (trust)',
  B: 'Body of individuals', J: 'Artificial juridical person', A: 'Central Government', S: 'State Government',
} as const;
export type DeductorType = keyof typeof DEDUCTOR_TYPES;
export const DEDUCTOR_TYPE_CODES = Object.keys(DEDUCTOR_TYPES) as DeductorType[];

/** The deductor and the person responsible for deduction, as the batch header carries them (Settings, TDS return). */
export interface TdsReturnSettings {
  tan: string; pan: string; deductorType: string;
  /** Left blank, the company's name. */
  name: string; branchDivision: string;
  address1: string; address2: string; address3: string; address4: string; city: string;
  /** The RPU's two-digit state code (not the GST code). */
  stateCode: string; pin: string; email: string; stdCode: string; phone: string;
  personName: string; personDesignation: string; personPan: string; personMobile: string;
}
export const DEFAULT_TDS_RETURN: TdsReturnSettings = {
  tan: '', pan: '', deductorType: '', name: '', branchDivision: '', address1: '', address2: '', address3: '', address4: '', city: '',
  stateCode: '', pin: '', email: '', stdCode: '', phone: '', personName: '', personDesignation: '', personPan: '', personMobile: '',
};
export const tdsReturnSettingsOf = (s: Partial<TdsReturnSettings> | null | undefined): TdsReturnSettings => ({ ...DEFAULT_TDS_RETURN, ...(s ?? {}) });

/** The ids, labels and where-to-fix of the deductor's required details, for messages: "Settings, TDS return: ...". */
const REQUIRED_DETAILS: readonly [keyof TdsReturnSettings, string][] = [
  ['tan', 'the TAN of the deductor'], ['pan', 'the PAN of the deductor'], ['deductorType', 'the deductor type'], ['address1', 'the first address line'], ['city', 'the town or city'],
  ['stateCode', 'the state code'], ['pin', 'the PIN code'], ['email', 'the email address'], ['personName', 'the name of the person responsible for deduction'],
  ['personDesignation', 'the designation of the person responsible'],
];

/** What stops a 26Q file being made from the company's settings: a detail missing or in the wrong shape. Empty when ready. */
export function deductorProblems(s: TdsReturnSettings): string[] {
  const out: string[] = [];
  for (const [k, label] of REQUIRED_DETAILS) if (!s[k].trim()) out.push(`Settings, TDS return: give ${label}`);
  const bad = (k: keyof TdsReturnSettings, ok: boolean, why: string) => { if (s[k].trim() && !ok) out.push(`Settings, TDS return: ${why}`); };
  bad('tan', TAN_PATTERN.test(s.tan.trim().toUpperCase()), 'the TAN is 4 letters, 5 digits and a letter');
  bad('pan', PAN_PATTERN.test(s.pan.trim().toUpperCase()), 'the PAN is 5 letters, 4 digits and a letter');
  bad('personPan', PAN_PATTERN.test(s.personPan.trim().toUpperCase()), 'the PAN of the person responsible is 5 letters, 4 digits and a letter');
  bad('deductorType', (DEDUCTOR_TYPE_CODES as string[]).includes(s.deductorType.trim().toUpperCase()), 'choose the deductor type from the list');
  bad('stateCode', /^\d{2}$/.test(s.stateCode.trim()), 'the state code is two digits');
  bad('pin', /^\d{6}$/.test(s.pin.trim()), 'the PIN code is six digits');
  bad('email', /^[^\s@^]+@[^\s@^]+\.[^\s@^]+$/.test(s.email.trim()), 'the email address is not valid');
  return out;
}

// ---------------------------------------------------------------- the layout

/**
 * The fields of each record, in file order (position 1 first). A record is written from values given by these names;
 * a name with no value is an empty field.
 */
export const TDS_26Q_LAYOUT = {
  FH: [
    'Line Number', 'Record Type', 'File Type', 'Upload Type', 'File Creation Date', 'File Sequence Number', 'Uploader Type', 'TAN of Deductor', 'Total Number of Batches',
    'Return Preparation Utility', 'Record Hash', 'FVU Version', 'File Hash', 'SAM Version', 'SAM Hash', 'SCM Version', 'SCM Hash',
  ],
  BH: [
    'Line Number', 'Record Type', 'Batch Number', 'Count of Challan Records', 'Form Number', 'Transaction Type', 'Batch Updation Indicator', 'Original RRR Number', 'Previous RRR Number',
    'RRR Number', 'RRR Date', 'Last TAN of Deductor', 'TAN of Deductor', 'Filler 1', 'PAN of Deductor', 'Assessment Year', 'Financial Year', 'Period', 'Name of Deductor',
    'Deductor Branch or Division', 'Deductor Address 1', 'Deductor Address 2', 'Deductor Address 3', 'Deductor Address 4', 'Deductor Address 5', 'Deductor State', 'Deductor PIN',
    'Deductor Email', 'Deductor STD Code', 'Deductor Telephone', 'Deductor Address Changed', 'Deductor Type', 'Responsible Person Name', 'Responsible Person Designation',
    'Responsible Person Address 1', 'Responsible Person Address 2', 'Responsible Person Address 3', 'Responsible Person Address 4', 'Responsible Person Address 5',
    'Responsible Person State', 'Responsible Person PIN', 'Responsible Person Email', 'Responsible Person Mobile', 'Responsible Person STD Code', 'Responsible Person Telephone',
    'Responsible Person Address Changed', 'Total Deposit Amount as per Challan', 'Unmatched Challan Count', 'Count of Salary Detail Records', 'Gross Total Income',
    'AIN of PAO or TDO', 'TAN of PAO or DDO', 'PAO Registration Number', 'DDO Registration Number', 'Ministry Name', 'Ministry Name Other', 'Filler 2', 'Filler 3', 'Filler 4',
    'Responsible Person PAN',
  ],
  CD: [
    'Line Number', 'Record Type', 'Batch Number', 'Challan Record Number', 'Count of Deductee Records', 'NIL Challan Indicator', 'Challan Updation Indicator', 'Filler 1', 'Filler 2',
    'Filler 3', 'Last Bank Challan Number', 'Bank Challan Number', 'Last Transfer Voucher Number', 'Transfer Voucher Number', 'Last Bank Branch Code', 'Bank Branch Code (BSR)',
    'Last Date of Bank Challan', 'Date of Bank Challan / Transfer Voucher', 'Filler 4', 'Section', 'TDS Income Tax (as per Challan)', 'TDS Surcharge (as per Challan)',
    'TDS Cess (as per Challan)', 'Interest (as per Challan)', 'Others (as per Challan)', 'Total Deposit Amount (as per Challan)', 'Last Total Deposit Amount',
    'Total Tax Deposit Amount (as per Deductee Annexure)', 'TDS Income Tax (as per Deductee Annexure)', 'TDS Surcharge (as per Deductee Annexure)',
    'TDS Cess (as per Deductee Annexure)', 'Total Income Tax Deducted (as per Deductee Annexure)', 'Total Tax Deposited (as per Deductee Annexure)',
    'Interest (as per Deductee Annexure)', 'Cheque or DD Number', 'By Book Entry or Cash', 'Remarks',
  ],
  DD: [
    'Line Number', 'Record Type', 'Batch Number', 'Challan Record Number', 'Deductee Record Number', 'Mode', 'Employee Serial Number', 'Deductee Code', 'Last Deductee PAN',
    'Deductee PAN', 'Last Deductee Reference Number', 'Deductee Reference Number', 'Deductee Name', 'TDS Income Tax', 'TDS Surcharge', 'TDS Cess',
    'Total Income Tax Deducted at Source', 'Last Total Income Tax Deducted at Source', 'Total Tax Deposited', 'Last Total Tax Deposited', 'Total Value of Purchase',
    'Amount of Payment or Credit', 'Date of Payment or Credit', 'Date of Deduction', 'Date of Deposit', 'Rate at which Tax Deducted', 'Grossing Up Indicator',
    'Book Entry Indicator', 'Date of Furnishing Tax Deduction Certificate', 'Reason for Non-Deduction or Lower Deduction', 'Number of Certificate under Section 197', 'Remarks',
    'Section Code',
  ],
} as const;
export type Tds26qRecord = keyof typeof TDS_26Q_LAYOUT;

/** A value in the file: no caret, no line break (they would split the record), surrounding spaces gone. */
const clean = (v: string | number | undefined) => String(v ?? '').replace(/[\^\r\n]+/g, ' ').trim();

/** One record: the values by field name in the layout's order. A name that is not in the layout is a mistake and throws. */
export function tds26qLine(type: Tds26qRecord, values: Record<string, string | number>): string {
  const layout: readonly string[] = TDS_26Q_LAYOUT[type];
  for (const k of Object.keys(values)) if (!layout.includes(k)) throw new Error(`Record ${type} has no field "${k}"`);
  return layout.map((name) => clean(values[name])).join('^');
}

/** A record line as its values by field name (what tests and the web check read back). */
export function tds26qFields(type: Tds26qRecord, line: string): Record<string, string> {
  const parts = line.split('^');
  const layout: readonly string[] = TDS_26Q_LAYOUT[type];
  return Object.fromEntries(layout.map((name, i) => [name, parts[i] ?? '']));
}

// ---------------------------------------------------------------- values

const money = (n: number) => r2(n).toFixed(2);
const rate = (n: number) => n.toFixed(4);
/** YYYY-MM-DD as ddmmyyyy. */
const ddmmyyyy = (d: string) => `${d.slice(8, 10)}${d.slice(5, 7)}${d.slice(0, 4)}`;

/**
 * The section as the file writes it: three characters, the last three of the section ("194C" is "94C", "194IA" is
 * "4IA", "193" stays "193"); null for text that is not a section code.
 */
export function tds26qSection(section: string): string | null {
  const s = section.trim().toUpperCase();
  return /^19\d[A-Z]{0,2}$/.test(s) ? s.slice(-3) : null;
}

/** A PAN as the deductee record carries it: the PAN, or the word the RPU takes for none or an invalid one. */
export const deducteePan = (pan: string | null | undefined) => (!pan?.trim() ? 'PANNOTAVBL' : PAN_PATTERN.test(pan.trim().toUpperCase()) ? pan.trim().toUpperCase() : 'PANINVALID');
/** 1 for a company, 2 for any other deductee: the fourth letter of a PAN says what kind of holder it is (C: company). */
export const deducteeCode = (pan: string | null | undefined) => (PAN_PATTERN.test((pan ?? '').trim().toUpperCase()) && pan!.trim().toUpperCase()[3] === 'C' ? '1' : '2');

/** The financial year and assessment year as six digits ("202627", "202728"), from the year's first day. */
export function tds26qYears(fyStart: string) {
  const y = Number(fyStart.slice(0, 4));
  const yy = (n: number) => String(n).slice(2);
  return { financialYear: `${y}${yy(y + 1)}`, assessmentYear: `${y + 1}${yy(y + 2)}` };
}

export interface Tds26qInput {
  settings: TdsReturnSettings;
  /** The company's name, for a deductor name left blank in the settings. */
  companyName: string;
  /** The financial year's first day (YYYY-MM-DD) and the quarter being filed. */
  fyStart: string; quarter: TdsQuarter;
  /** The day the file is made (YYYY-MM-DD). */
  createdOn: string;
  /** The quarter's deductions with their challan (tdsReturn), and the challans of the period. */
  rows: readonly TdsReturnRow[]; challans: readonly TdsChallanRef[];
}
export interface Tds26qResult {
  /** The file, or null while something stops it (problems). */
  text: string | null; fileName: string;
  /** What stops the file. */
  problems: string[];
  /** What the file carries but a person should look at (a deductee with no PAN, a line cut to the RPU's length). */
  warnings: string[];
  counts: { challans: number; deductees: number };
  totals: { deducted: number; deposited: number };
}

/** Address lines and names have a length the RPU accepts; longer text is cut and a warning says so. */
const LIMITS = { name: 75, address: 25 } as const;

/**
 * Builds the 26Q file of a quarter from its deductions and challans. Every deduction must be on a challan, and each
 * challan's tax must equal the tax of the deductions on it (the FVU checks both); anything else is a problem and no
 * file is made, so the person fixes the books and not the file. The deductor comes from the company settings.
 */
export function tds26q(input: Tds26qInput): Tds26qResult {
  const { settings: s, rows, challans } = input;
  const problems = deductorProblems(s);
  const warnings: string[] = [];
  const years = tds26qYears(input.fyStart);
  const fileName = `26Q_${s.tan.trim().toUpperCase() || 'TAN'}_${years.financialYear.slice(0, 4)}-${years.financialYear.slice(4)}_${input.quarter}.txt`;
  const empty = (): Tds26qResult => ({ text: null, fileName, problems, warnings, counts: { challans: 0, deductees: 0 }, totals: { deducted: 0, deposited: 0 } });
  if (!rows.length) {
    problems.push(`No TDS was deducted in ${input.quarter} (${TDS_QUARTERS[input.quarter].toLowerCase()}) in this branch: there is nothing to file`);
    return empty();
  }
  for (const r of rows) if (!tds26qSection(r.sectionCode)) problems.push(`Section ${r.sectionCode} (${r.docNo ?? r.docType}) is not a TDS section code of Form 26Q`);

  // Every deduction on a challan; every challan's tax equal to the deductions on it.
  const open = rows.filter((r) => !r.challanId);
  if (open.length) {
    problems.push(`${open.length} deduction${open.length === 1 ? ' is' : 's are'} on no challan (${open.slice(0, 5).map((r) => `${r.docNo ?? r.docType} ${r.sectionCode}`).join(', ')}${open.length > 5 ? ', …' : ''}): enter the challan that paid the tax`);
  }
  const byChallan = new Map<string, TdsReturnRow[]>();
  for (const r of rows) if (r.challanId) byChallan.set(r.challanId, [...(byChallan.get(r.challanId) ?? []), r]);
  const used = challans.filter((c) => byChallan.has(c.id)).sort((a, b) => a.challanDate.localeCompare(b.challanDate) || a.challanNo.localeCompare(b.challanNo));
  for (const c of challans) {
    const deducted = r2((byChallan.get(c.id) ?? []).reduce((t, r) => t + r.tds, 0));
    if (!byChallan.has(c.id)) problems.push(`Challan ${c.challanNo} of ${c.challanDate.slice(0, 10)} (section ${c.sectionCode}) pays no deduction of this quarter`);
    else if (deducted !== r2(c.tdsAmount)) problems.push(`Challan ${c.challanNo} of ${c.challanDate.slice(0, 10)}: it deposited ${money(c.tdsAmount)} and the deductions on it are ${money(deducted)}`);
  }
  if (problems.length) return empty();

  const cut = (v: string, n: number, what: string) => { const t = clean(v); if (t.length > n) { warnings.push(`${what} is cut to ${n} characters`); return t.slice(0, n); } return t; };
  const deductor = cut(s.name.trim() || input.companyName, LIMITS.name, 'The deductor name');
  const addr = (v: string, n: number) => cut(v, LIMITS.address, `Address line ${n}`);
  const lines: string[] = [];
  const push = (type: Tds26qRecord, values: Record<string, string | number>) => { lines.push(tds26qLine(type, { 'Line Number': lines.length + 1, 'Record Type': type, ...values })); };
  const tan = s.tan.trim().toUpperCase();

  push('FH', {
    'File Type': 'NS1', 'Upload Type': 'R', 'File Creation Date': ddmmyyyy(input.createdOn), 'File Sequence Number': 1, 'Uploader Type': 'D', 'TAN of Deductor': tan,
    'Total Number of Batches': 1, 'Return Preparation Utility': 'I2I ERP',
  });
  const deposited = r2(used.reduce((t, c) => t + r2(c.tdsAmount) + r2(c.interest ?? 0) + r2(c.fee ?? 0), 0));
  push('BH', {
    'Batch Number': 1, 'Count of Challan Records': used.length, 'Form Number': '26Q', 'TAN of Deductor': tan, 'PAN of Deductor': s.pan.trim().toUpperCase(),
    'Assessment Year': years.assessmentYear, 'Financial Year': years.financialYear, Period: input.quarter, 'Name of Deductor': deductor, 'Deductor Branch or Division': cut(s.branchDivision, LIMITS.name, 'The branch or division'),
    'Deductor Address 1': addr(s.address1, 1), 'Deductor Address 2': addr(s.address2, 2), 'Deductor Address 3': addr(s.address3, 3), 'Deductor Address 4': addr(s.address4, 4), 'Deductor Address 5': addr(s.city, 5),
    'Deductor State': s.stateCode.trim(), 'Deductor PIN': s.pin.trim(), 'Deductor Email': s.email.trim(), 'Deductor STD Code': s.stdCode.trim(), 'Deductor Telephone': s.phone.trim(),
    'Deductor Address Changed': 'N', 'Deductor Type': s.deductorType.trim().toUpperCase(),
    'Responsible Person Name': cut(s.personName, LIMITS.name, 'The name of the person responsible'), 'Responsible Person Designation': cut(s.personDesignation, LIMITS.name, 'The designation'),
    'Responsible Person Address 1': addr(s.address1, 1), 'Responsible Person Address 2': addr(s.address2, 2), 'Responsible Person Address 3': addr(s.address3, 3), 'Responsible Person Address 4': addr(s.address4, 4),
    'Responsible Person Address 5': addr(s.city, 5), 'Responsible Person State': s.stateCode.trim(), 'Responsible Person PIN': s.pin.trim(), 'Responsible Person Email': s.email.trim(),
    'Responsible Person Mobile': s.personMobile.trim(), 'Responsible Person STD Code': s.stdCode.trim(), 'Responsible Person Telephone': s.phone.trim(), 'Responsible Person Address Changed': 'N',
    'Total Deposit Amount as per Challan': money(deposited), 'Unmatched Challan Count': 0, 'Responsible Person PAN': s.personPan.trim().toUpperCase(),
  });

  let deductee = 0;
  let deducted = 0;
  used.forEach((c, ci) => {
    const mine = (byChallan.get(c.id) ?? []).sort((a, b) => a.docDate.localeCompare(b.docDate) || a.partyName.localeCompare(b.partyName) || (a.docNo ?? '').localeCompare(b.docNo ?? ''));
    const tax = r2(mine.reduce((t, r) => t + r.tds, 0));
    const total = r2(r2(c.tdsAmount) + r2(c.interest ?? 0) + r2(c.fee ?? 0));
    push('CD', {
      'Batch Number': 1, 'Challan Record Number': ci + 1, 'Count of Deductee Records': mine.length, 'NIL Challan Indicator': 'N', 'Bank Challan Number': c.challanNo, 'Bank Branch Code (BSR)': c.bsrCode,
      'Date of Bank Challan / Transfer Voucher': ddmmyyyy(c.challanDate), Section: tds26qSection(c.sectionCode) ?? '', 'TDS Income Tax (as per Challan)': money(c.tdsAmount), 'TDS Surcharge (as per Challan)': money(0), 'TDS Cess (as per Challan)': money(0),
      'Interest (as per Challan)': money(c.interest ?? 0), 'Others (as per Challan)': money(c.fee ?? 0), 'Total Deposit Amount (as per Challan)': money(total),
      'Total Tax Deposit Amount (as per Deductee Annexure)': money(tax), 'TDS Income Tax (as per Deductee Annexure)': money(tax), 'TDS Surcharge (as per Deductee Annexure)': money(0), 'TDS Cess (as per Deductee Annexure)': money(0),
      'Total Income Tax Deducted (as per Deductee Annexure)': money(tax), 'Total Tax Deposited (as per Deductee Annexure)': money(tax), 'By Book Entry or Cash': 'N',
    });
    for (const r of mine) {
      deductee += 1;
      deducted = r2(deducted + r.tds);
      const pan = deducteePan(r.pan);
      if (pan !== r.pan?.trim().toUpperCase()) warnings.push(`${r.partyName} (${r.partyCode}) has ${pan === 'PANNOTAVBL' ? 'no PAN' : 'an invalid PAN'}: the file says ${pan}`);
      push('DD', {
        'Batch Number': 1, 'Challan Record Number': ci + 1, 'Deductee Record Number': deductee, Mode: 'O', 'Deductee Code': deducteeCode(r.pan), 'Deductee PAN': pan, 'Deductee Reference Number': cut(r.partyCode, 20, 'A deductee reference'),
        'Deductee Name': cut(r.partyName, LIMITS.name, `The name of ${r.partyCode}`), 'TDS Income Tax': money(r.tds), 'TDS Surcharge': money(0), 'TDS Cess': money(0), 'Total Income Tax Deducted at Source': money(r.tds), 'Total Tax Deposited': money(r.tds),
        'Amount of Payment or Credit': money(r.base), 'Date of Payment or Credit': ddmmyyyy(r.docDate), 'Date of Deduction': ddmmyyyy(r.docDate), 'Date of Deposit': ddmmyyyy(c.challanDate),
        'Rate at which Tax Deducted': rate(r.ratePct), 'Grossing Up Indicator': 'N', 'Book Entry Indicator': 'N', 'Section Code': tds26qSection(r.sectionCode) ?? '',
      });
    }
  });
  return { text: `${lines.join('\r\n')}\r\n`, fileName, problems, warnings: [...new Set(warnings)], counts: { challans: used.length, deductees: deductee }, totals: { deducted, deposited } };
}
