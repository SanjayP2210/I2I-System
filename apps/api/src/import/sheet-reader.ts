import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { sniff } from '../common/uploads';

/**
 * 6g import reader: Excel (.xlsx) and CSV, read row by row with a row limit that stops the read as soon as it is
 * passed (a small file that unpacks to millions of rows never fills memory). Headers are lower-cased with spaces
 * removed; a row with no value at all is skipped. IMPORT_MAX_ROWS (default 10,000) data rows per file.
 */
export const importMaxRows = (env = process.env) => (Number(env.IMPORT_MAX_ROWS) > 0 ? Number(env.IMPORT_MAX_ROWS) : 10_000);

const tooLarge = (max: number) => new BadRequestException({ code: 'IMPORT_TOO_LARGE', message: `At most ${max} rows per file: split the sheet and import each part` });
const headerKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '');

const cell = (v: ExcelJS.CellValue): string => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('text' in v) return String((v as { text: unknown }).text).trim();
    if ('result' in v) return String((v as { result: unknown }).result ?? '').trim();
    if ('richText' in v) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('').trim();
  }
  return String(v).trim();
};

/** CSV text to rows of cells: quotes, doubled quotes inside quotes, commas and line breaks inside quotes, CRLF, a leading BOM. */
export function parseCsv(text: string, onRow: (cells: string[]) => void): void {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let started = false;
  const endField = () => { row.push(field); field = ''; started = false; };
  const endRow = () => { endField(); onRow(row); row = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
    } else if (c === '"' && !started) { quoted = true; started = true; }
    else if (c === ',') endField();
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; endRow(); }
    else { field += c; started = true; }
  }
  if (field !== '' || row.length) endRow();
}

/** Rows keyed by header. `kind` is found from the file's own first bytes when not given. */
export async function readRows(buf: Buffer, opts: { kind?: 'xlsx' | 'csv'; maxRows?: number } = {}): Promise<Record<string, string>[]> {
  const max = opts.maxRows ?? importMaxRows();
  const kind = opts.kind ?? sniff(buf) ?? 'xlsx';
  const out: Record<string, string>[] = [];
  let headers: string[] = [];
  const add = (cells: string[], first: boolean) => {
    if (first) { headers = cells.map(headerKey); return; }
    if (!cells.some((c) => c !== '')) return;
    if (out.length >= max) throw tooLarge(max);
    const o: Record<string, string> = {};
    headers.forEach((h, i) => { if (h) o[h] = (cells[i] ?? '').trim(); });
    out.push(o);
  };

  if (kind === 'csv') {
    let n = 0;
    parseCsv(buf.toString('utf8'), (cells) => add(cells, n++ === 0));
    return out;
  }

  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([buf]), { entries: 'emit', sharedStrings: 'cache', worksheets: 'emit', hyperlinks: 'ignore' });
  let sheets = 0;
  try {
    for await (const ws of reader) {
      sheets++;
      let n = 0;
      for await (const row of ws as AsyncIterable<ExcelJS.Row>) {
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (c, i) => { cells[i - 1] = cell(c.value); });
        for (let i = 0; i < cells.length; i++) cells[i] ??= '';
        add(cells, n++ === 0);
      }
      break; // the first sheet only
    }
    if (!sheets) throw new BadRequestException('Workbook has no sheets');
    return out;
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    // ExcelJS's streaming reader cannot read every workbook (it needs the workbook index before the sheets): read it whole, with the same limit.
  }
  out.length = 0;
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as never);
    const ws = wb.worksheets[0];
    if (!ws) throw new BadRequestException('Workbook has no sheets');
    if (ws.actualRowCount - 1 > max) throw tooLarge(max);
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (c, i) => { cells[i - 1] = cell(c.value); });
      for (let i = 0; i < cells.length; i++) cells[i] ??= '';
      add(cells, n === 1);
    });
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    throw new BadRequestException({ code: 'IMPORT_UNREADABLE', message: 'The file could not be read as an Excel workbook: save it again as .xlsx or CSV' });
  }
  return out;
}
