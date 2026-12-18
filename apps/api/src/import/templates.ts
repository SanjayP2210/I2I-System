import * as ExcelJS from 'exceljs';
import { LEDGER_GROUPS, PARTY_TYPES, STOCK_TYPE_CODES } from '@erp/shared';
import { PrismaService } from '../prisma.service';

/**
 * 6g import templates: for each import kind the columns, one invented example row, and the values each dropdown
 * column accepts, read from the company's own masters (regions, industries, states, payment terms, units, godowns).
 * The workbook has a "Template" sheet and an "Allowed values" sheet. Example rows are sample data only.
 */
export const TEMPLATE_KINDS = ['customers', 'vendors', 'parties', 'items', 'ledgers', 'cities', 'hsn', 'opening-balances', 'opening-stock'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export const isTemplateKind = (k: string): k is TemplateKind => (TEMPLATE_KINDS as readonly string[]).includes(k);

interface Column { key: string; required?: boolean; allowed?: string; note?: string }
interface Def { label: string; columns: Column[]; example: Record<string, string> }

const PARTY_COLUMNS: Column[] = [
  { key: 'code', required: true, note: 'Your own code, unique' }, { key: 'name', required: true },
  { key: 'gstin', note: '15 characters; its first two digits are the state' }, { key: 'state', allowed: 'state' },
  { key: 'city', note: 'A new city is added under its state' }, { key: 'region', allowed: 'region' }, { key: 'industry', allowed: 'industry' },
  { key: 'paymentterm', allowed: 'paymentterm' }, { key: 'phone' }, { key: 'email' },
];
const PARTY_EXAMPLE = { code: 'P-0001', name: 'Sample Traders Pvt Ltd', gstin: '24AABCS1234F1Z5', state: 'Gujarat', city: 'Rajkot', phone: '9000000000', email: 'accounts@sample.invalid' };

export const TEMPLATES: Record<TemplateKind, Def> = {
  customers: { label: 'Customers', columns: PARTY_COLUMNS, example: PARTY_EXAMPLE },
  vendors: { label: 'Vendors', columns: PARTY_COLUMNS, example: { ...PARTY_EXAMPLE, code: 'V-0001', name: 'Sample Castings Supplier' } },
  parties: { label: 'Customers and vendors', columns: [PARTY_COLUMNS[0], PARTY_COLUMNS[1], { key: 'type', allowed: 'partytype', note: 'Blank means CUSTOMER' }, ...PARTY_COLUMNS.slice(2)], example: { ...PARTY_EXAMPLE, type: 'CUSTOMER' } },
  items: {
    label: 'Items', example: { code: 'IT-0001', name: 'Sample Monoblock Pump', uom: 'NOS', hsn: '84137010', salesrate: '18500', purchaserate: '12000' },
    columns: [{ key: 'code', required: true }, { key: 'name', required: true }, { key: 'uom', allowed: 'uom', note: 'Blank means NOS' }, { key: 'hsn', allowed: 'hsn', note: 'Must exist in HSN and SAC Codes' }, { key: 'salesrate' }, { key: 'purchaserate' }],
  },
  ledgers: {
    label: 'Ledgers', example: { code: 'L-0001', name: 'Sample Bank Account', group: 'ASSET', openingbalance: '0' },
    columns: [{ key: 'code', required: true }, { key: 'name', required: true }, { key: 'group', required: true, allowed: 'ledgergroup' }, { key: 'openingbalance', note: 'At most 2 decimals' }],
  },
  cities: { label: 'Cities', example: { name: 'Rajkot', state: 'Gujarat', stdcode: '0281' }, columns: [{ key: 'name', required: true }, { key: 'state', required: true, allowed: 'state' }, { key: 'stdcode' }] },
  hsn: {
    label: 'HSN and SAC codes', example: { code: '84137010', description: 'Sample centrifugal pumps', gstrate: '18' },
    columns: [{ key: 'code', required: true, note: '4, 6 or 8 digits' }, { key: 'description', required: true }, { key: 'gstrate', required: true, allowed: 'gstrate', note: 'An active GST rate of the company' }],
  },
  'opening-balances': {
    label: 'Opening balances (a draft entry of the chosen branch and year)', example: { ledger: 'L-0001', party: '', refno: '', refdate: '', duedate: '', debit: '25000', credit: '0', remarks: 'Sample opening balance' },
    columns: [
      { key: 'ledger', required: true, allowed: 'ledger', note: 'Ledger code. For a customer or vendor bill leave it as the party\'s own ledger code' }, { key: 'party', allowed: 'party', note: 'Party code, for an open bill' },
      { key: 'refno', note: 'Bill number (open bills)' }, { key: 'refdate', note: 'YYYY-MM-DD' }, { key: 'duedate', note: 'YYYY-MM-DD' },
      { key: 'debit', required: true, note: 'Zero or more, 2 decimals' }, { key: 'credit', required: true, note: 'Zero or more, 2 decimals' }, { key: 'remarks' },
    ],
  },
  'opening-stock': {
    label: 'Opening stock (a draft entry of the chosen branch)', example: { item: 'IT-0001', godown: 'MAIN', location: '', stocktype: 'FRESH', qty: '5', rate: '12000' },
    columns: [{ key: 'item', required: true, allowed: 'item' }, { key: 'godown', required: true, allowed: 'godown' }, { key: 'location', note: 'A location of that godown' }, { key: 'stocktype', allowed: 'stocktype', note: 'Blank means FRESH' }, { key: 'qty', required: true, note: 'Above zero' }, { key: 'rate', note: 'Blank means the purchase rate' }],
  },
};

const MAX_LISTED = 500;

/** The values each dropdown column accepts for this company, by the `allowed` key of the columns. */
export async function allowedValues(prisma: PrismaService, tenantId: string): Promise<Record<string, string[]>> {
  const act = { tenantId, isActive: true };
  const [states, regions, industries, terms, uoms, hsn, taxes, godowns, ledgers, parties, items] = await Promise.all([
    prisma.state.findMany({ where: act, select: { name: true, code: true }, orderBy: { name: 'asc' } }),
    prisma.region.findMany({ where: act, select: { name: true }, orderBy: { name: 'asc' } }),
    prisma.industry.findMany({ where: act, select: { name: true }, orderBy: { name: 'asc' } }),
    prisma.paymentTerm.findMany({ where: act, select: { code: true }, orderBy: { code: 'asc' } }),
    prisma.uom.findMany({ where: act, select: { code: true }, orderBy: { code: 'asc' } }),
    prisma.hsn.findMany({ where: act, select: { code: true }, orderBy: { code: 'asc' }, take: MAX_LISTED }),
    prisma.tax.findMany({ where: act, select: { rate: true }, orderBy: { rate: 'asc' } }),
    prisma.godown.findMany({ where: act, select: { code: true }, orderBy: { code: 'asc' } }),
    prisma.ledger.findMany({ where: act, select: { code: true }, orderBy: { code: 'asc' }, take: MAX_LISTED }),
    prisma.party.findMany({ where: act, select: { code: true }, orderBy: { code: 'asc' }, take: MAX_LISTED }),
    prisma.item.findMany({ where: act, select: { code: true }, orderBy: { code: 'asc' }, take: MAX_LISTED }),
  ]);
  return {
    state: states.map((s) => s.name), region: regions.map((r) => r.name), industry: industries.map((r) => r.name), paymentterm: terms.map((t) => t.code),
    uom: uoms.map((u) => u.code), hsn: hsn.map((h) => h.code), gstrate: [...new Set(taxes.map((t) => String(Number(t.rate))))], godown: godowns.map((g) => g.code),
    ledger: ledgers.map((l) => l.code), party: parties.map((p) => p.code), item: items.map((i) => i.code),
    partytype: [...PARTY_TYPES], ledgergroup: [...LEDGER_GROUPS], stocktype: [...STOCK_TYPE_CODES],
  };
}

const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const toCsv = (rows: string[][]) => `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

/** The template as CSV (header and the example row) or as a workbook with the allowed values on a second sheet. */
export async function buildTemplate(kind: TemplateKind, allowed: Record<string, string[]>, format: 'xlsx' | 'csv' | 'values'): Promise<{ body: Buffer | string; type: string; name: string }> {
  const def = TEMPLATES[kind];
  const keys = def.columns.map((c) => c.key);
  if (format === 'csv') return { body: toCsv([keys, keys.map((k) => def.example[k] ?? '')]), type: 'text/csv; charset=utf-8', name: `${kind}-template.csv` };
  const dropdowns = [...new Set(def.columns.map((c) => c.allowed).filter(Boolean) as string[])];
  if (format === 'values') {
    const longest = Math.max(0, ...dropdowns.map((d) => allowed[d]?.length ?? 0));
    const rows = [dropdowns, ...Array.from({ length: longest }, (_, i) => dropdowns.map((d) => allowed[d]?.[i] ?? ''))];
    return { body: toCsv(rows), type: 'text/csv; charset=utf-8', name: `${kind}-allowed-values.csv` };
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Template');
  ws.addRow(keys).font = { bold: true };
  ws.addRow(keys.map((k) => def.example[k] ?? ''));
  keys.forEach((_, i) => { ws.getColumn(i + 1).width = 22; });
  const help = wb.addWorksheet('Columns');
  help.addRow(['Column', 'Required', 'Notes']).font = { bold: true };
  for (const c of def.columns) help.addRow([c.key, c.required ? 'Yes' : 'No', c.note ?? (c.allowed ? 'One of the values on the Allowed values sheet' : '')]);
  help.addRow([]);
  help.addRow(['Row 2 of the Template sheet is an example: replace or delete it.']);
  help.getColumn(1).width = 18; help.getColumn(3).width = 70;
  if (dropdowns.length) {
    const vals = wb.addWorksheet('Allowed values');
    vals.addRow(dropdowns).font = { bold: true };
    const longest = Math.max(...dropdowns.map((d) => allowed[d]?.length ?? 0));
    for (let i = 0; i < longest; i++) vals.addRow(dropdowns.map((d) => allowed[d]?.[i] ?? ''));
    dropdowns.forEach((_, i) => { vals.getColumn(i + 1).width = 24; });
  }
  return { body: Buffer.from(await wb.xlsx.writeBuffer()), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name: `${kind}-template.xlsx` };
}

/** "unknown region X: allowed: A, B, C (did you mean B?)" — the allowed values named in the message, the closest one suggested. */
export function unknownValue(what: string, value: string, allowed: string[]): string {
  const v = value.trim().toLowerCase();
  const near = allowed.find((a) => a.toLowerCase().startsWith(v.slice(0, 3)) && v.length >= 3) ?? allowed.find((a) => v.length >= 3 && a.toLowerCase().includes(v));
  const list = allowed.length <= 12 ? allowed.join(', ') : `${allowed.slice(0, 12).join(', ')} and ${allowed.length - 12} more (see the template's Allowed values sheet)`;
  return `unknown ${what} "${value}"${allowed.length ? `: use one of ${list}` : ''}${near ? ` (did you mean ${near}?)` : ''}`;
}
