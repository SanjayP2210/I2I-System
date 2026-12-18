import { BadRequestException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { IsObject, IsString, Matches, MaxLength } from 'class-validator';
import * as ExcelJS from 'exceljs';
import { printMoney } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from './audit.service';
import { AuthUser } from './auth';
import { hiddenKeys } from './hidden-fields';

/** Most rows one export writes (13_UX_GUIDELINES: export when permitted). A bigger list asks for a narrower filter. */
export const EXPORT_LIMIT = 10_000;

/** One column of an export: the header people see and the API field it comes from (dropped when that field is hidden). */
export interface ExportColumn<R = any> { header: string; field: string; value?: (r: R) => unknown; /** An amount of money, printed with its sign; left out: by the field (MONEY_FIELDS). */ money?: boolean | ((r: R) => boolean) }

/** Fields that hold an amount of money in the reports. A column can say it itself (money: true or false). */
const MONEY_FIELDS: ReadonlySet<string> = new Set([
  'adjustedAmount', 'advance', 'allocatedAmount', 'amount', 'balance', 'balanceLabel', 'base', 'basic', 'billTotal', 'cgstIn', 'cgstOut', 'charges', 'closing', 'closingCr', 'closingDr', 'closingLabel', 'confirmedAmount', 'credit',
  'debit', 'deducted', 'deposited', 'difference', 'estimatedCharges', 'fee', 'grandTotal', 'igstIn', 'igstOut', 'input', 'interest', 'invoiceTotal', 'materialAmount', 'net', 'netAmount', 'netPayable', 'netRate', 'noted', 'onBasic', 'opening',
  'openingBalance', 'openingCr', 'openingDr', 'output', 'outstanding', 'overdue', 'paid', 'payments', 'pendingAmount', 'processAmount', 'purchaseRate', 'rate', 'receipts', 'salesRate', 'sgstIn', 'sgstOut', 'stockValue', 'tax', 'taxTotal',
  'taxableIn', 'taxableOut', 'taxableTotal', 'tds', 'tdsAmount', 'total', 'totalAmount', 'totalCredit', 'totalDebit', 'totalValue', 'value',
]);

/**
 * An amount as a printed report shows it, with the rupee sign (or the row's own currency code), or null when the column
 * holds no money. Balances given as text ("1200.00 Dr") keep their side.
 */
export function moneyText(c: ExportColumn, row: unknown, v: unknown): string | null {
  const on = typeof c.money === 'function' ? c.money(row) : c.money ?? (MONEY_FIELDS.has(c.field) && !c.header.includes('%'));
  if (!on) return null;
  const cur = (row as { currency?: string | { code?: string } | null } | null)?.currency;
  const currency = (typeof cur === 'string' ? cur : cur?.code) || 'INR';
  if (typeof v === 'number') return printMoney(v, currency);
  const side = typeof v === 'string' ? /^(-?\d+(?:\.\d+)?)( (?:Dr|Cr))?$/.exec(v) : null;
  return side ? `${printMoney(side[1], currency)}${side[2] ?? ''}` : null;
}

/** Turns a value into what a spreadsheet cell can hold: numbers stay numbers, nested masters show their name. */
export function cellValue(v: unknown): string | number | boolean | Date | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' || v instanceof Date) return v;
  if (typeof v === 'object' && typeof (v as { toNumber?: unknown }).toNumber === 'function') return (v as { toNumber: () => number }).toNumber();
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return (o.name ?? o.code ?? o.description ?? null) as string | null;
  }
  return String(v);
}

/** The columns a user may export: a column whose field is hidden from them (05: hidden fields) is left out entirely. */
export function visibleColumns<R>(columns: ExportColumn<R>[], hiddenFields: Iterable<string>): ExportColumn<R>[] {
  const hidden = hiddenKeys(hiddenFields);
  return columns.filter((c) => !hidden.has(c.field));
}

/** An .xlsx workbook with one sheet: a bold header row, then one row per record. */
export async function toXlsx<R>(sheet: string, columns: ExportColumn<R>[], rows: R[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.field, width: Math.max(12, c.header.length + 2) }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(columns.map((c) => cellValue(c.value ? c.value(r) : (r as Record<string, unknown>)[c.field])));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Draws a report as a PDF with the company's letterhead: set by PrintModule (6b), which knows the print profile. */
type ReportPdf = (u: AuthUser, title: string, sheets: { name: string; columns: ExportColumn[]; rows: unknown[] }[], filters: object) => Promise<Buffer>;
let reportPdf: ReportPdf | null = null;
export const setReportPdf = (fn: ReportPdf) => { reportPdf = fn; };
/** Most rows a printed report holds: a longer one is exported to Excel. */
export const PDF_ROW_LIMIT = 2_000;
const wantsPdf = (filters: object) => (filters as { format?: string }).format === 'pdf';

async function reportFile(audit: AuditService, u: AuthUser, entity: string, sheets: { name: string; columns: ExportColumn[]; rows: unknown[] }[], filters: object): Promise<StreamableFile> {
  const rows = sheets.reduce((s, x) => s + x.rows.length, 0);
  if (!reportPdf) throw new BadRequestException({ code: 'PDF_NOT_AVAILABLE', message: 'PDF printing is not available' });
  if (rows > PDF_ROW_LIMIT) throw new BadRequestException({ code: 'PDF_TOO_LARGE', message: `More than ${PDF_ROW_LIMIT} rows match: narrow the filter, or export to Excel` });
  const buf = await reportPdf(u, entity, sheets, filters);
  await audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'EXPORT', entity, after: { format: 'pdf', rows, filters, columns: sheets.flatMap((s) => s.columns.map((c) => c.field)) } });
  return new StreamableFile(buf, { type: 'application/pdf', disposition: `attachment; filename="${entity}-${new Date().toISOString().slice(0, 10)}.pdf"`, length: buf.length });
}

/**
 * Exports a list (same filters as the screen) as an .xlsx download, audited as EXPORT with the filters and row count.
 * Hidden fields never leave the server: their columns are dropped before the file is written.
 */
export async function exportList<R>(
  audit: AuditService, u: AuthUser, entity: string, columns: ExportColumn<R>[] | ((rows: R[]) => ExportColumn<R>[]), fetch: (take: number) => Promise<R[]>, filters: object,
): Promise<StreamableFile> {
  const rows = await fetch(EXPORT_LIMIT + 1);
  if (rows.length > EXPORT_LIMIT) {
    throw new BadRequestException({ code: 'EXPORT_TOO_LARGE', message: `More than ${EXPORT_LIMIT} rows match: narrow the filter and export again` });
  }
  const cols = visibleColumns(typeof columns === 'function' ? columns(rows) : columns, u.hiddenFields);
  if (wantsPdf(filters)) return reportFile(audit, u, entity, [{ name: entity, columns: cols as ExportColumn[], rows }], filters);
  const buf = await toXlsx(entity, cols, rows);
  await audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'EXPORT', entity, after: { rows: rows.length, filters, columns: cols.map((c) => c.field) } });
  const stamp = new Date().toISOString().slice(0, 10);
  return new StreamableFile(buf, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    disposition: `attachment; filename="${entity}-${stamp}.xlsx"`,
    length: buf.length,
  });
}

/** One sheet of a workbook export. */
export interface ExportSheet<R = any> { name: string; columns: ExportColumn<R>[]; rows: R[] }

/**
 * Exports several sheets in one .xlsx (for example a return: details, challans, summary), audited as EXPORT with the
 * filters and each sheet's row count. Hidden fields are dropped from every sheet as in exportList.
 */
export async function exportSheets(audit: AuditService, u: AuthUser, entity: string, sheets: ExportSheet[], filters: object): Promise<StreamableFile> {
  if (sheets.some((s) => s.rows.length > EXPORT_LIMIT)) {
    throw new BadRequestException({ code: 'EXPORT_TOO_LARGE', message: `More than ${EXPORT_LIMIT} rows match: narrow the filter and export again` });
  }
  if (wantsPdf(filters)) return reportFile(audit, u, entity, sheets.map((s) => ({ name: s.name, columns: visibleColumns(s.columns, u.hiddenFields), rows: s.rows })), filters);
  const wb = new ExcelJS.Workbook();
  for (const sh of sheets) {
    const cols = visibleColumns(sh.columns, u.hiddenFields);
    const ws = wb.addWorksheet(sh.name.slice(0, 31));
    ws.columns = cols.map((c) => ({ header: c.header, key: c.field, width: Math.max(12, c.header.length + 2) }));
    ws.getRow(1).font = { bold: true };
    for (const r of sh.rows) ws.addRow(cols.map((c) => cellValue(c.value ? c.value(r) : (r as Record<string, unknown>)[c.field])));
  }
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  await audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'EXPORT', entity, after: { sheets: sheets.map((s) => ({ name: s.name, rows: s.rows.length })), filters } });
  const stamp = new Date().toISOString().slice(0, 10);
  return new StreamableFile(buf, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    disposition: `attachment; filename="${entity}-${stamp}.xlsx"`,
    length: buf.length,
  });
}

// ---------------------------------------------------------------- saved filters

/** A saved filter: a name and the list's query parameters (q, isActive, approvalStatus, ...), never page numbers. */
export class SavedFilterDto {
  @IsString() @MaxLength(60) @Matches(/\S/, { message: 'name must not be blank' }) name: string;
  @IsObject() params: Record<string, string>;
}

/** Cleans the parameters a filter keeps: short strings only, at most 12, no paging. */
export function cleanFilterParams(params: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    if (['page', 'pageSize'].includes(k) || v === '' || v === null || v === undefined) continue;
    if (!/^[a-zA-Z]{1,40}$/.test(k) || typeof v !== 'string' || v.length > 200) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `params.${k}: a short text value is expected`, fieldErrors: [{ field: `params.${k}`, message: 'A short text value is expected' }] });
    }
    out[k] = v;
  }
  if (Object.keys(out).length > 12) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'A filter keeps at most 12 conditions' });
  return out;
}

/**
 * Saved filters (13_UX_GUIDELINES): each user's own named filters per list, e.g. "Vendors in Gujarat". Rows of the
 * user and company only; saving a name again replaces it. Saves and deletes are audited.
 */
@Injectable()
export class SavedFiltersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  list(u: AuthUser, listKey: string) {
    return this.prisma.savedFilter.findMany({
      where: { tenantId: u.tenantId, userId: u.userId, listKey },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, params: true, updatedAt: true },
    });
  }

  save(u: AuthUser, listKey: string, dto: SavedFilterDto) {
    const name = dto.name.trim();
    const params = cleanFilterParams(dto.params);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.savedFilter.upsert({
        where: { tenantId_userId_listKey_name: { tenantId: u.tenantId, userId: u.userId, listKey, name } },
        create: { tenantId: u.tenantId, userId: u.userId, listKey, name, params, createdBy: u.userId, updatedBy: u.userId },
        update: { params, updatedBy: u.userId, rowVersion: { increment: 1 } },
        select: { id: true, name: true, params: true, updatedAt: true },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'SAVE', entity: 'saved_filter', entityId: row.id, after: { listKey, name, params } }, tx);
      return row;
    });
  }

  remove(u: AuthUser, listKey: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.savedFilter.findFirst({ where: { id, tenantId: u.tenantId, userId: u.userId, listKey } });
      if (!before) throw new NotFoundException();
      await tx.savedFilter.delete({ where: { tenantId: u.tenantId, id } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'DELETE', entity: 'saved_filter', entityId: id, before: { listKey, name: before.name, params: before.params } }, tx);
      return { ok: true };
    });
  }
}
