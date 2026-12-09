import { BadRequestException, Controller, Injectable, Module, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { PARTY_TYPES } from '@erp/shared';
import { GSTIN_RE } from '../masters/masters.module';
import { hiddenKeys, stripHiddenDeep } from '../common/hidden-fields';

export interface RowError { row: number; message: string }
export interface ImportReport { dryRun: boolean; total: number; valid: number; duplicates: number; errors: RowError[]; created: number }

type PartyRow = { code: string; name: string; type: string; gstin?: string; city?: string; state?: string; phone?: string; email?: string };
type ItemRow = { code: string; name: string; uom?: string; hsn?: string; gstRate?: number; salesRate?: number; purchaseRate?: number };

const cell = (v: ExcelJS.CellValue): string => (v == null ? '' : typeof v === 'object' && 'text' in v ? String((v as any).text) : String(v)).trim();

/** Reads the first sheet into objects keyed by lower-cased header. */
export async function readSheet(buf: Buffer): Promise<Record<string, string>[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.worksheets[0];
  if (!ws) throw new BadRequestException('Workbook has no sheets');
  const headers: string[] = [];
  ws.getRow(1).eachCell((c, i) => (headers[i] = cell(c.value).toLowerCase().replace(/\s+/g, '')));
  const out: Record<string, string>[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const o: Record<string, string> = {};
    headers.forEach((h, i) => h && (o[h] = cell(row.getCell(i).value)));
    if (Object.values(o).some(Boolean)) out.push(o);
  });
  return out;
}

export function validateParty(r: Record<string, string>): { ok?: PartyRow; error?: string } {
  if (!r.code || !r.name) return { error: 'code and name are required' };
  const type = (r.type || 'CUSTOMER').toUpperCase();
  if (!(PARTY_TYPES as readonly string[]).includes(type)) return { error: `invalid type ${r.type}` };
  const gstin = r.gstin?.toUpperCase();
  if (gstin && !GSTIN_RE.test(gstin)) return { error: `invalid GSTIN ${r.gstin}` };
  return { ok: { code: r.code, name: r.name, type, gstin: gstin || undefined, city: r.city || undefined, state: r.state || undefined, phone: r.phone || undefined, email: r.email || undefined } };
}

export function validateItem(r: Record<string, string>): { ok?: ItemRow; error?: string } {
  if (!r.code || !r.name) return { error: 'code and name are required' };
  const num = (v?: string) => (v ? Number(v) : undefined);
  const gstRate = num(r.gstrate), salesRate = num(r.salesrate), purchaseRate = num(r.purchaserate);
  if ([gstRate, salesRate, purchaseRate].some((n) => n !== undefined && Number.isNaN(n))) return { error: 'rate columns must be numbers' };
  return { ok: { code: r.code, name: r.name, uom: r.uom || undefined, hsn: r.hsn || undefined, gstRate, salesRate, purchaseRate } };
}

@Injectable()
export class ImportService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async run(u: AuthUser, kind: 'parties' | 'items', buf: Buffer, dryRun: boolean): Promise<ImportReport> {
    const rows = await readSheet(buf);
    const errors: RowError[] = [];
    const seen = new Set<string>();
    const good: any[] = [];
    let duplicates = 0;

    const existingCodes = new Set(
      (kind === 'parties'
        ? await this.prisma.party.findMany({ where: { tenantId: u.tenantId }, select: { code: true } })
        : await this.prisma.item.findMany({ where: { tenantId: u.tenantId }, select: { code: true } })).map((x) => x.code.toLowerCase()),
    );

    rows.forEach((r, i) => {
      const rowNo = i + 2;
      const res = kind === 'parties' ? validateParty(r) : validateItem(r);
      if (res.error) return errors.push({ row: rowNo, message: res.error });
      const key = res.ok!.code.toLowerCase();
      if (seen.has(key) || existingCodes.has(key)) { duplicates++; return errors.push({ row: rowNo, message: `duplicate code ${res.ok!.code}` }); }
      seen.add(key);
      good.push(res.ok);
    });

    let created = 0;
    if (!dryRun && good.length) {
      // A file upload is not a JSON body, so HiddenFieldsInterceptor cannot see it: a role that may not see a field
      // (the purchase rate, say) may not load it from a spreadsheet either. The column falls back to its default.
      const keys = hiddenKeys(u.hiddenFields);
      const data = good.map((g) => ({ ...stripHiddenDeep(g, keys), tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }));
      created = await this.prisma.$transaction(async (tx) => {
        const r = kind === 'parties'
          ? await tx.party.createMany({ data, skipDuplicates: true })
          : await tx.item.createMany({ data, skipDuplicates: true });
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'IMPORT', entity: kind, after: { created: r.count, skipped: rows.length - r.count } }, tx);
        return r.count;
      });
    }
    return { dryRun, total: rows.length, valid: good.length, duplicates, errors, created };
  }
}

@ApiTags('import')
@Controller('import')
export class ImportController {
  constructor(private svc: ImportService) {}

  /** POST ?dryRun=true to preview; POST ?dryRun=false to commit. Only clean rows are imported. */
  @Post('parties') @RequirePerm('sys.import.create') @UseInterceptors(FileInterceptor('file'))
  parties(@CurrentUser() u: AuthUser, @UploadedFile() f: Express.Multer.File, @Query('dryRun') dryRun = 'true') {
    if (!f) throw new BadRequestException('file is required');
    return this.svc.run(u, 'parties', f.buffer, dryRun !== 'false');
  }

  @Post('items') @RequirePerm('sys.import.create') @UseInterceptors(FileInterceptor('file'))
  items(@CurrentUser() u: AuthUser, @UploadedFile() f: Express.Multer.File, @Query('dryRun') dryRun = 'true') {
    if (!f) throw new BadRequestException('file is required');
    return this.svc.run(u, 'items', f.buffer, dryRun !== 'false');
  }
}

@Module({ providers: [ImportService], controllers: [ImportController] })
export class ImportModule {}
