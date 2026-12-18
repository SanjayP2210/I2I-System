import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { constants, inflateRawSync } from 'zlib';
import { sniff, uploadMaxBytes } from '../common/uploads';

/**
 * 6g import reader: Excel (.xlsx) and CSV. Before any row is read the file is refused when it is over a limit:
 * its size (UPLOAD_MAX_MB), and for a workbook the unpacked size of its first sheet (IMPORT_MAX_UNPACKED_MB) and the
 * row count the sheet declares, both read from the zip's directory and the sheet's first bytes; for a CSV a count of
 * its rows that builds nothing. Then the rows are read one by one with the row limit, which stops the read as soon as
 * it is passed (a sheet that declares no size, or lies about it, never fills memory). A workbook the streaming reader
 * cannot read is refused: it is never loaded whole. Headers are lower-cased with spaces removed; a row with no value
 * at all is skipped. IMPORT_MAX_ROWS (default 10,000) data rows per file.
 */
export const importMaxRows = (env = process.env) => (Number(env.IMPORT_MAX_ROWS) > 0 ? Number(env.IMPORT_MAX_ROWS) : 10_000);
/** The longest a workbook may take to read: IMPORT_READ_TIMEOUT_SECONDS (default 30). */
export const importReadTimeoutMs = (env = process.env) => (Number(env.IMPORT_READ_TIMEOUT_SECONDS) > 0 ? Number(env.IMPORT_READ_TIMEOUT_SECONDS) : 30) * 1000;
/** The most the first sheet of a workbook may unpack to: IMPORT_MAX_UNPACKED_MB (default 50). */
export const importMaxUnpackedBytes = (env = process.env) => (Number(env.IMPORT_MAX_UNPACKED_MB) > 0 ? Number(env.IMPORT_MAX_UNPACKED_MB) : 50) * 1024 * 1024;

const tooLarge = (max: number) => new BadRequestException({ code: 'IMPORT_TOO_LARGE', message: `At most ${max} rows per file: split the sheet and import each part` });
const unreadable = () => new BadRequestException({ code: 'IMPORT_UNREADABLE', message: 'The file could not be read as an Excel workbook: save it again as .xlsx or CSV' });
const fileTooLarge = (what: string) => new BadRequestException({ code: 'IMPORT_FILE_TOO_LARGE', message: `The file is too large (${what}): split the sheet and import each part` });

interface ZipEntry { name: string; method: number; compressed: number; size: number; offset: number; /** where its central directory record starts and ends */ cdAt: number; cdEnd: number }

/** The entries of a zip from its central directory (no entry is unpacked). Null when the bytes are not a readable zip. */
export function zipEntries(buf: Buffer): ZipEntry[] | null {
  // The end-of-directory record is in the last 22 bytes plus a comment of at most 64 KB.
  const from = Math.max(0, buf.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buf.length - 22; i >= from; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const out: ZipEntry[] = [];
  const start = at;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32);
    const end = at + 46 + nameLen + extraLen + commentLen;
    out.push({
      method: buf.readUInt16LE(at + 10), compressed: buf.readUInt32LE(at + 20), size: buf.readUInt32LE(at + 24),
      offset: buf.readUInt32LE(at + 42), name: buf.toString('utf8', at + 46, at + 46 + nameLen), cdAt: at, cdEnd: end,
    });
    at = end;
  }
  if (out.some((e) => e.offset >= start)) return null;
  return Object.assign(out, { cdStart: start });
}

/**
 * The same zip with the worksheets moved to the end: ExcelJS's streaming reader must see xl/workbook.xml before the
 * sheets, and some writers (ExcelJS itself, so our own templates) put it after. Only the packed bytes of each entry
 * are moved and the directory's offsets rewritten: nothing is unpacked, and the copy is the size of the file.
 */
export function sheetsLast(buf: Buffer, entries: ZipEntry[] & { cdStart?: number }): Buffer {
  const isSheet = (e: ZipEntry) => /^xl\/worksheets\//i.test(e.name);
  const byOffset = [...entries].sort((a, b) => a.offset - b.offset);
  const cdStart = entries.cdStart ?? buf.length;
  const span = (e: ZipEntry) => { const i = byOffset.indexOf(e); return [e.offset, i + 1 < byOffset.length ? byOffset[i + 1].offset : cdStart] as const; };
  const order = [...byOffset.filter((e) => !isSheet(e)), ...byOffset.filter(isSheet)];
  if (order.every((e, i) => e === byOffset[i])) return buf;
  const parts: Buffer[] = [];
  const offsets = new Map<ZipEntry, number>();
  let pos = 0;
  for (const e of order) {
    const [a, b] = span(e);
    offsets.set(e, pos);
    parts.push(buf.subarray(a, b));
    pos += b - a;
  }
  const cdNew = pos;
  for (const e of entries) {
    const rec = Buffer.from(buf.subarray(e.cdAt, e.cdEnd));
    rec.writeUInt32LE(offsets.get(e)!, 42);
    parts.push(rec);
    pos += rec.length;
  }
  const last = entries.length ? entries[entries.length - 1].cdEnd : cdStart;
  const eocd = Buffer.from(buf.subarray(last));
  eocd.writeUInt32LE(cdNew, 16);
  parts.push(eocd);
  return Buffer.concat(parts);
}

/** The first few KB of an entry, unpacked (at most 64 KB out, whatever the packing ratio); '' when they cannot be read. */
function entryHead(buf: Buffer, e: ZipEntry): string {
  const at = e.offset;
  if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50) return '';
  const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
  const packed = buf.subarray(start, Math.min(buf.length, start + Math.min(e.compressed || 16 * 1024, 16 * 1024)));
  if (e.method === 0) return packed.toString('utf8');
  if (e.method !== 8) return '';
  try {
    return inflateRawSync(packed, { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: 64 * 1024 }).toString('utf8');
  } catch {
    return '';
  }
}

/** The data rows a sheet declares in its <dimension ref="A1:H120"/> (the header row not counted), or null. */
export function declaredRows(sheetHead: string): number | null {
  const m = /<(?:\w+:)?dimension\s+ref="[A-Z]*(\d+)(?::[A-Z]*(\d+))?"/.exec(sheetHead);
  if (!m) return null;
  const last = Number(m[2] ?? m[1]);
  return Number.isFinite(last) ? Math.max(0, last - 1) : null;
}

/** A workbook's checks before it is read: unpacked size and declared rows of its first sheet. */
export function precheckXlsx(buf: Buffer, maxRows: number, maxUnpacked = importMaxUnpackedBytes()): ZipEntry[] {
  const entries = zipEntries(buf);
  if (!entries) throw unreadable();
  const sheets = entries.filter((e) => /^xl\/worksheets\/[^/]+\.xml$/i.test(e.name));
  const sheet = sheets.find((e) => /\/sheet1\.xml$/i.test(e.name)) ?? sheets[0];
  if (!sheet) throw new BadRequestException({ code: 'IMPORT_UNREADABLE', message: 'The workbook has no sheets' });
  if (sheet.size > maxUnpacked) throw fileTooLarge(`its first sheet unpacks to more than ${Math.round(maxUnpacked / 1024 / 1024)} MB`);
  const total = entries.reduce((t, e) => t + e.size, 0);
  if (total > maxUnpacked * 2) throw fileTooLarge(`it unpacks to more than ${Math.round((maxUnpacked * 2) / 1024 / 1024)} MB`);
  const rows = declaredRows(entryHead(buf, sheet));
  if (rows !== null && rows > maxRows) throw tooLarge(maxRows);
  return entries;
}

/**
 * Rows of a CSV with a value (the header included), counted without building a row: quotes respected. It never
 * counts more rows than the reader keeps (spaces and empty quotes are not a value here), so it never refuses a file
 * the reader would take; the reader's own limit catches the rest.
 */
export function countCsvRows(buf: Buffer): number {
  let rows = 0, quoted = false, filled = false;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === 0x22) { quoted = !quoted; continue; } // a doubled quote toggles twice: no change
    if (quoted) { filled = true; continue; }
    if (c === 0x0a || c === 0x0d) { if (filled) rows++; filled = false; continue; }
    if (c !== 0x2c && c !== 0x20 && c !== 0x09 && !(i < 3 && (c === 0xef || c === 0xbb || c === 0xbf))) filled = true;
  }
  return filled ? rows + 1 : rows;
}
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
  // Size first, before a byte of content is looked at (the upload limit also stops it at the door).
  if (buf.length > uploadMaxBytes()) throw fileTooLarge(`more than ${Math.round(uploadMaxBytes() / 1024 / 1024)} MB`);
  const kind = opts.kind ?? sniff(buf) ?? 'xlsx';
  if (kind === 'csv' && countCsvRows(buf) - 1 > max) throw tooLarge(max);
  if (kind === 'xlsx') buf = sheetsLast(buf, precheckXlsx(buf, max));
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

  const input = Readable.from([buf]);
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(input, { entries: 'emit', sharedStrings: 'cache', worksheets: 'emit', hyperlinks: 'ignore' });
  let sheets = 0;
  const read = async () => {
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
  };
  // A damaged packed sheet can leave the streaming reader waiting for ever: past the time limit the file is refused.
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => { input.destroy(); reject(unreadable()); }, importReadTimeoutMs()); });
  try {
    await Promise.race([read(), limit]);
    if (!sheets) throw new BadRequestException({ code: 'IMPORT_UNREADABLE', message: 'The workbook has no sheets' });
    return out;
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    // No fallback that loads the whole workbook into memory: a file the streaming reader cannot read is refused.
    throw unreadable();
  } finally {
    clearTimeout(timer);
  }
}

