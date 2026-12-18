import * as ExcelJS from 'exceljs';
import { countCsvRows, declaredRows, parseCsv, precheckXlsx, readRows, zipEntries } from './sheet-reader';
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

describe('import limits before reading (pre-go-live)', () => {
  it('refuses a file over the size limit before looking at its content', async () => {
    const env = process.env.UPLOAD_MAX_MB;
    process.env.UPLOAD_MAX_MB = '1';
    try {
      await expect(readRows(Buffer.alloc(1024 * 1024 + 1, 0x41), { kind: 'csv' })).rejects.toMatchObject({ response: { code: 'IMPORT_FILE_TOO_LARGE' } });
    } finally {
      process.env.UPLOAD_MAX_MB = env;
    }
  });

  it('a workbook declares its rows: one over the limit is refused from the zip directory and the sheet head', async () => {
    const big = await xlsx([['code'], ...Array.from({ length: 30 }, (_, i) => [`C${i}`])]);
    const entries = zipEntries(big)!;
    expect(entries.map((e) => e.name)).toContain('xl/worksheets/sheet1.xml');
    expect(() => precheckXlsx(big, 29)).toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'IMPORT_TOO_LARGE' }) }));
    expect(() => precheckXlsx(big, 30)).not.toThrow();
  });

  it('a sheet that unpacks over the limit is refused without unpacking it', async () => {
    const big = await xlsx([['code'], ...Array.from({ length: 200 }, (_, i) => [`C${i}`.padEnd(200, 'x')])]);
    expect(() => precheckXlsx(big, 10_000, 1024)).toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'IMPORT_FILE_TOO_LARGE' }) }));
  });

  it('reads the declared rows of a dimension', () => {
    expect(declaredRows('<worksheet><dimension ref="A1:H120"/>')).toBe(119);
    expect(declaredRows('<x:dimension ref="A1"/>')).toBe(0);
    expect(declaredRows('<worksheet><sheetData>')).toBeNull();
  });

  it('counts CSV rows without building them, never more than the reader keeps', async () => {
    const text = '\uFEFFcode,name\r\nA,"two\nlines"\n,,\n"",""\nB,x';
    expect(countCsvRows(Buffer.from(text))).toBe(3);
    expect(await readRows(Buffer.from(text), { kind: 'csv' })).toHaveLength(2);
    await expect(readRows(Buffer.from(['code', 'A', 'B', 'C'].join('\n')), { kind: 'csv', maxRows: 2 })).rejects.toMatchObject({ response: { code: 'IMPORT_TOO_LARGE' } });
  });

  it('a workbook the streaming reader cannot read is refused, never loaded whole', async () => {
    const good = await xlsx([['code'], ['A']]);
    // Damage the first sheet's packed bytes (the directory stays readable).
    const sheet = zipEntries(good)!.find((e) => e.name === 'xl/worksheets/sheet1.xml')!;
    const bad = Buffer.from(good);
    const start = sheet.offset + 30 + bad.readUInt16LE(sheet.offset + 26) + bad.readUInt16LE(sheet.offset + 28);
    bad.fill(0xff, start, start + Math.min(sheet.compressed, 64));
    const env = process.env.IMPORT_READ_TIMEOUT_SECONDS;
    process.env.IMPORT_READ_TIMEOUT_SECONDS = '1';
    try {
      await expect(readRows(bad, { kind: 'xlsx' })).rejects.toMatchObject({ response: { code: 'IMPORT_UNREADABLE' } });
    } finally {
      process.env.IMPORT_READ_TIMEOUT_SECONDS = env;
    }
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
