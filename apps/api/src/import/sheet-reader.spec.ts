import * as ExcelJS from 'exceljs';
import { parseCsv, readRows } from './sheet-reader';
import { buildTemplate, TEMPLATES, TEMPLATE_KINDS, unknownValue } from './templates';

const csv = (text: string) => { const rows: string[][] = []; parseCsv(text, (r) => rows.push(r)); return rows; };
async function xlsx(rows: (string | number | null)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  rows.forEach((r) => ws.addRow(r));
  wb.addWorksheet('Second').addRow(['ignored']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('import reader (6g)', () => {
  it('parses CSV: quotes, doubled quotes, commas and line breaks inside quotes, CRLF, BOM, a last line with no break', () => {
    expect(csv('\uFEFFcode,name\r\nA1,"Smith, ""Bolt"" Co"\r\nB2,"two\nlines"\nC3,x')).toEqual([['code', 'name'], ['A1', 'Smith, "Bolt" Co'], ['B2', 'two\nlines'], ['C3', 'x']]);
    expect(csv('a,,c\n')).toEqual([['a', '', 'c']]);
  });

  it('reads a CSV into rows keyed by lower-cased header without spaces, skipping empty rows', async () => {
    const rows = await readRows(Buffer.from('Code, Payment Term ,Name\nA1,CR30,One\n,,\nB2,,Two\n'), { kind: 'csv' });
    expect(rows).toEqual([{ code: 'A1', paymentterm: 'CR30', name: 'One' }, { code: 'B2', paymentterm: '', name: 'Two' }]);
  });

  it('reads the first sheet of an .xlsx row by row', async () => {
    const rows = await readRows(await xlsx([['Code', 'Qty'], ['A1', 5], [null, null], ['B2', 7.5]]), { kind: 'xlsx' });
    expect(rows).toEqual([{ code: 'A1', qty: '5' }, { code: 'B2', qty: '7.5' }]);
  });

  it('stops at the row limit with IMPORT_TOO_LARGE, for CSV and for Excel', async () => {
    const data = Array.from({ length: 6 }, (_, i) => [`C${i}`]);
    await expect(readRows(Buffer.from(['code', ...data.map((d) => d[0])].join('\n')), { kind: 'csv', maxRows: 5 })).rejects.toMatchObject({ response: { code: 'IMPORT_TOO_LARGE' } });
    await expect(readRows(await xlsx([['code'], ...data]), { kind: 'xlsx', maxRows: 5 })).rejects.toMatchObject({ response: { code: 'IMPORT_TOO_LARGE' } });
    expect(await readRows(await xlsx([['code'], ...data.slice(0, 5)]), { kind: 'xlsx', maxRows: 5 })).toHaveLength(5);
  });

  it('finds the kind from the bytes when it is not given, and refuses a broken workbook in plain words', async () => {
    expect(await readRows(Buffer.from('code\nA\n'))).toEqual([{ code: 'A' }]);
    await expect(readRows(Buffer.from('PK\u0003\u0004 not really a workbook'), { kind: 'xlsx' })).rejects.toMatchObject({ response: { code: 'IMPORT_UNREADABLE' } });
  });
});

describe('import templates (6g)', () => {
  const allowed = { state: ['Gujarat', 'Maharashtra'], region: ['North', 'South'], industry: ['Textiles'], paymentterm: ['CR30'], uom: ['NOS', 'KGS'], hsn: ['84137010'], gstrate: ['5', '18'], godown: ['MAIN'], ledger: ['L-1'], party: ['P-1'], item: ['IT-1'], partytype: ['CUSTOMER', 'VENDOR', 'BOTH'], ledgergroup: ['ASSET'], stocktype: ['FRESH'] };

  it('every kind has a template whose example row only uses its own columns', () => {
    for (const k of TEMPLATE_KINDS) {
      const keys = TEMPLATES[k].columns.map((c) => c.key);
      expect(Object.keys(TEMPLATES[k].example).filter((e) => !keys.includes(e))).toEqual([]);
    }
  });

  it('the workbook has the Template, Columns and Allowed values sheets, and the allowed values are the company\'s', async () => {
    const t = await buildTemplate('customers', allowed, 'xlsx');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(t.body as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Template', 'Columns', 'Allowed values']);
    const header = (wb.getWorksheet('Allowed values')!.getRow(1).values as string[]).slice(1);
    expect(header).toEqual(['state', 'region', 'industry', 'paymentterm']);
    expect(wb.getWorksheet('Allowed values')!.getRow(2).getCell(2).value).toBe('North');
    expect(t.name).toBe('customers-template.xlsx');
  });

  it('CSV template: header and example; values CSV: one column per dropdown', async () => {
    expect(String((await buildTemplate('ledgers', allowed, 'csv')).body)).toContain('code,name,group,openingbalance');
    const v = String((await buildTemplate('items', allowed, 'values')).body);
    expect(v).toContain('uom,hsn');
    expect(v).toContain('KGS');
  });

  it('an unknown value names the allowed values and the nearest one', () => {
    expect(unknownValue('region', 'Nort', ['North', 'South'])).toBe('unknown region "Nort": use one of North, South (did you mean North?)');
    expect(unknownValue('region', 'Mars', ['North'])).toBe('unknown region "Mars": use one of North');
    expect(unknownValue('state', 'x', Array.from({ length: 20 }, (_, i) => `S${i}`))).toContain('and 8 more');
  });
});
