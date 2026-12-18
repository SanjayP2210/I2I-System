import { BadRequestException, Controller, Injectable, Module, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import * as ExcelJS from 'exceljs';
import { LEDGER_GROUPS, PARTY_TYPES, splitGst, GST_START_DATE, DEFAULT_SETTINGS, masterStatusOnSave, nameKey } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { GSTIN_RE } from '../masters/masters.module';
import { hiddenKeys, stripHiddenDeep } from '../common/hidden-fields';
import { checkedUpload, uploadOptions } from '../common/uploads';

export interface RowError { row: number; message: string }
export interface ImportReport { dryRun: boolean; total: number; valid: number; duplicates: number; errors: RowError[]; created: number }

export const IMPORT_KINDS = ['parties', 'items', 'ledgers', 'cities', 'hsn'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
/** Kinds that are masters under maker-checker (05 Approval model): imported rows are submitted like any new master. */
const APPROVAL_KINDS: readonly ImportKind[] = ['parties', 'items', 'ledgers'];

const cell = (v: ExcelJS.CellValue): string => (v == null ? '' : typeof v === 'object' && 'text' in v ? String((v as any).text) : String(v)).trim();

/** Reads the first sheet into objects keyed by lower-cased header. */
export async function readSheet(buf: Buffer): Promise<Record<string, string>[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.worksheets[0];
  if (!ws) throw new BadRequestException('Workbook has no sheets');
  // 6f: a small file can unpack to millions of rows; IMPORT_MAX_ROWS (default 10,000) per file.
  const maxRows = Number(process.env.IMPORT_MAX_ROWS) > 0 ? Number(process.env.IMPORT_MAX_ROWS) : 10_000;
  if (ws.actualRowCount - 1 > maxRows) throw new BadRequestException({ code: 'IMPORT_TOO_LARGE', message: `At most ${maxRows} rows per file: split the sheet and import each part` });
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

// ---------------------------------------------------------------- shape checks (pure, unit tested)

export function validateParty(r: Record<string, string>) {
  if (!r.code || !r.name) return { error: 'code and name are required' };
  const type = (r.type || 'CUSTOMER').toUpperCase();
  if (!(PARTY_TYPES as readonly string[]).includes(type)) return { error: `invalid type ${r.type}` };
  const gstin = r.gstin?.toUpperCase();
  if (gstin && !GSTIN_RE.test(gstin)) return { error: `invalid GSTIN ${r.gstin}` };
  return { ok: { code: r.code, name: r.name, type, gstin: gstin || undefined, city: r.city || undefined, state: r.state || undefined, region: r.region || undefined, industry: r.industry || undefined, paymentTerm: r.paymentterm || undefined, phone: r.phone || undefined, email: r.email || undefined } };
}

export function validateItem(r: Record<string, string>) {
  if (!r.code || !r.name) return { error: 'code and name are required' };
  const num = (v?: string) => (v ? Number(v) : undefined);
  const salesRate = num(r.salesrate), purchaseRate = num(r.purchaserate);
  if ([salesRate, purchaseRate].some((n) => n !== undefined && Number.isNaN(n))) return { error: 'rate columns must be numbers' };
  return { ok: { code: r.code, name: r.name, uom: (r.uom || 'NOS').toUpperCase(), hsn: r.hsn || undefined, salesRate, purchaseRate } };
}

export function validateLedger(r: Record<string, string>) {
  if (!r.code || !r.name) return { error: 'code and name are required' };
  if (!r.group) return { error: `group is required (${LEDGER_GROUPS.join(', ')})` };
  const group = r.group.toUpperCase();
  if (!(LEDGER_GROUPS as readonly string[]).includes(group)) return { error: `invalid group ${r.group}: use ${LEDGER_GROUPS.join(', ')}` };
  const raw = r.openingbalance?.replace(/,/g, '');
  if (raw && !/^-?[0-9]+(\.[0-9]{1,2})?$/.test(raw)) return { error: 'openingbalance must be a number with at most 2 decimals' };
  return { ok: { code: r.code, name: r.name, group, openingBalance: raw ? Number(raw) : undefined } };
}

export function validateCity(r: Record<string, string>) {
  if (!r.name || !r.state) return { error: 'name and state are required' };
  if (r.stdcode && !/^0?[0-9]{2,4}$/.test(r.stdcode)) return { error: `invalid STD code ${r.stdcode}` };
  return { ok: { name: r.name, state: r.state, stdCode: r.stdcode || undefined } };
}

export function validateHsn(r: Record<string, string>) {
  if (!r.code || !r.description) return { error: 'code and description are required' };
  if (!/^[0-9]{4}([0-9]{2}){0,2}$/.test(r.code)) return { error: `invalid HSN/SAC code ${r.code}: 4, 6 or 8 digits` };
  if (!r.gstrate) return { error: 'gstrate is required (for example 18)' };
  const rate = Number(r.gstrate);
  if (Number.isNaN(rate)) return { error: 'gstrate must be a number' };
  return { ok: { code: r.code, description: r.description, rate, isService: /^99[0-9]{4}$/.test(r.code) } };
}

// ---------------------------------------------------------------- lookups against the company's masters

const norm = (s: string) => s.trim().toLowerCase();

/** Finds the company's masters by the codes and names a spreadsheet uses. Loaded once per import. */
export class Lookups {
  states = new Map<string, string>();      // name, code or GST code -> id
  stateGst = new Map<string, string>();    // GST code -> id
  cities = new Map<string, string>();      // stateId|name -> id
  regions = new Map<string, string>();     // nameKey -> id
  industries = new Map<string, string>();  // nameKey -> id
  terms = new Map<string, string>();       // code -> id
  uoms = new Map<string, string>();        // code -> id
  hsn = new Map<string, string>();         // code -> id
  taxByRate = new Map<number, string>();   // active rate -> id

  static async load(prisma: PrismaService, tenantId: string) {
    const l = new Lookups();
    const [states, cities, regions, industries, terms, uoms, hsn, taxes] = await Promise.all([
      prisma.state.findMany({ where: { tenantId, isActive: true }, select: { id: true, code: true, name: true, gstStateCode: true } }),
      prisma.city.findMany({ where: { tenantId }, select: { id: true, stateId: true, name: true } }),
      prisma.region.findMany({ where: { tenantId, isActive: true }, select: { id: true, name: true } }),
      prisma.industry.findMany({ where: { tenantId, isActive: true }, select: { id: true, name: true } }),
      prisma.paymentTerm.findMany({ where: { tenantId, isActive: true }, select: { id: true, code: true } }),
      prisma.uom.findMany({ where: { tenantId, isActive: true }, select: { id: true, code: true } }),
      prisma.hsn.findMany({ where: { tenantId, isActive: true }, select: { id: true, code: true } }),
      prisma.tax.findMany({ where: { tenantId, isActive: true }, select: { id: true, rate: true } }),
    ]);
    for (const s of states) {
      l.states.set(norm(s.name), s.id); l.states.set(norm(s.code), s.id);
      if (s.gstStateCode) { l.states.set(s.gstStateCode, s.id); l.stateGst.set(s.gstStateCode, s.id); }
    }
    for (const c of cities) l.cities.set(`${c.stateId}|${norm(c.name)}`, c.id);
    for (const r of regions) l.regions.set(nameKey(r.name), r.id);
    for (const i of industries) l.industries.set(nameKey(i.name), i.id);
    for (const t of terms) l.terms.set(t.code.toUpperCase(), t.id);
    for (const u of uoms) l.uoms.set(u.code.toUpperCase(), u.id);
    for (const h of hsn) l.hsn.set(h.code, h.id);
    for (const t of taxes) l.taxByRate.set(Number(t.rate), t.id);
    return l;
  }
}

export type Prepared = { key: string; data: Record<string, unknown>; newCity?: { stateId: string; name: string } };

/** Turns a validated row into data for its table, or an error naming what is missing. */
export function resolve(kind: ImportKind, ok: Record<string, any>, l: Lookups): Prepared | { error: string } {
  switch (kind) {
    case 'parties': {
      let stateId = ok.state ? l.states.get(norm(ok.state)) : undefined;
      if (ok.state && !stateId) return { error: `unknown state ${ok.state}` };
      const gstState = ok.gstin ? l.stateGst.get(ok.gstin.slice(0, 2)) : undefined;
      if (stateId && gstState && stateId !== gstState) return { error: `GSTIN ${ok.gstin} is registered in another state than ${ok.state}` };
      stateId ??= gstState;
      if (ok.city && !stateId) return { error: `city ${ok.city} needs a state (state column or GSTIN)` };
      const paymentTermId = ok.paymentTerm ? l.terms.get(ok.paymentTerm.toUpperCase()) : undefined;
      if (ok.paymentTerm && !paymentTermId) return { error: `unknown payment term ${ok.paymentTerm}` };
      const regionId = ok.region ? l.regions.get(nameKey(ok.region)) : undefined;
      if (ok.region && !regionId) return { error: `unknown region ${ok.region}: add it first (Regions)` };
      const industryId = ok.industry ? l.industries.get(nameKey(ok.industry)) : undefined;
      if (ok.industry && !industryId) return { error: `unknown industry ${ok.industry}: add it first (Industries)` };
      const cityName = ok.city?.trim();
      const cityId = cityName ? l.cities.get(`${stateId}|${norm(cityName)}`) : undefined;
      return {
        key: ok.code.toLowerCase(),
        data: { code: ok.code, name: ok.name, type: ok.type, gstin: ok.gstin, phone: ok.phone, email: ok.email, stateId, cityId, paymentTermId, regionId, industryId },
        ...(cityName && !cityId ? { newCity: { stateId: stateId!, name: cityName } } : {}),
      };
    }
    case 'items': {
      const uomId = l.uoms.get(ok.uom);
      if (!uomId) return { error: `unknown unit ${ok.uom}` };
      const hsnId = ok.hsn ? l.hsn.get(ok.hsn) : undefined;
      if (ok.hsn && !hsnId) return { error: `unknown HSN/SAC code ${ok.hsn}: add it first (HSN and SAC Codes)` };
      return { key: ok.code.toLowerCase(), data: { code: ok.code, name: ok.name, uomId, hsnId, salesRate: ok.salesRate, purchaseRate: ok.purchaseRate } };
    }
    case 'ledgers':
      return { key: ok.code.toLowerCase(), data: { code: ok.code, name: ok.name, group: ok.group, openingBalance: ok.openingBalance } };
    case 'cities': {
      const stateId = l.states.get(norm(ok.state));
      if (!stateId) return { error: `unknown state ${ok.state}` };
      return { key: `${stateId}|${norm(ok.name)}`, data: { stateId, name: ok.name, stdCode: ok.stdCode } };
    }
    case 'hsn': {
      const taxId = l.taxByRate.get(ok.rate);
      if (!taxId) return { error: `no active GST rate of ${ok.rate}%` };
      return { key: ok.code, data: { code: ok.code, description: ok.description, isService: ok.isService, taxId } };
    }
  }
}

const VALIDATORS: Record<ImportKind, (r: Record<string, string>) => { ok?: Record<string, unknown>; error?: string }> = {
  parties: validateParty, items: validateItem, ledgers: validateLedger, cities: validateCity, hsn: validateHsn,
};

@Injectable()
export class ImportService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async existingKeys(kind: ImportKind, tenantId: string): Promise<Set<string>> {
    switch (kind) {
      case 'parties': return new Set((await this.prisma.party.findMany({ where: { tenantId }, select: { code: true } })).map((x) => x.code.toLowerCase()));
      case 'items': return new Set((await this.prisma.item.findMany({ where: { tenantId }, select: { code: true } })).map((x) => x.code.toLowerCase()));
      case 'ledgers': return new Set((await this.prisma.ledger.findMany({ where: { tenantId }, select: { code: true } })).map((x) => x.code.toLowerCase()));
      case 'cities': return new Set((await this.prisma.city.findMany({ where: { tenantId }, select: { stateId: true, name: true } })).map((x) => `${x.stateId}|${norm(x.name)}`));
      case 'hsn': return new Set((await this.prisma.hsn.findMany({ where: { tenantId }, select: { code: true } })).map((x) => x.code));
    }
  }

  /**
   * Preview (dryRun) or import one sheet. Codes and names in the sheet are found in the company's masters; a row
   * whose reference is unknown is an error and is not imported. A party's new city is added under its state.
   */
  async run(u: AuthUser, kind: ImportKind, buf: Buffer, dryRun: boolean): Promise<ImportReport> {
    const rows = await readSheet(buf);
    const [lookups, existing] = await Promise.all([Lookups.load(this.prisma, u.tenantId), this.existingKeys(kind, u.tenantId)]);
    const errors: RowError[] = [];
    const seen = new Set<string>();
    const good: Prepared[] = [];
    let duplicates = 0;

    rows.forEach((r, i) => {
      const rowNo = i + 2;
      const v = VALIDATORS[kind](r);
      if (v.error) return errors.push({ row: rowNo, message: v.error });
      const p = resolve(kind, v.ok!, lookups);
      if ('error' in p) return errors.push({ row: rowNo, message: p.error });
      if (seen.has(p.key) || existing.has(p.key)) { duplicates++; return errors.push({ row: rowNo, message: 'already exists' }); }
      seen.add(p.key);
      good.push(p);
    });

    let created = 0;
    if (!dryRun && good.length) {
      // A file upload is not a JSON body, so HiddenFieldsInterceptor cannot see it: a role that may not see a field
      // (the purchase rate, say) may not load it from a spreadsheet either. The column falls back to its default.
      const keys = hiddenKeys(u.hiddenFields);
      const stamp = { tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId };
      created = await this.prisma.$transaction(async (tx) => {
        // New cities named by parties: one per state and name.
        const newCities = new Map(good.filter((g) => g.newCity).map((g) => [`${g.newCity!.stateId}|${norm(g.newCity!.name)}`, g.newCity!]));
        for (const [key, c] of newCities) {
          const city = await tx.city.create({ data: { ...stamp, stateId: c.stateId, name: c.name } });
          for (const g of good) if (g.newCity && `${g.newCity.stateId}|${norm(g.newCity.name)}` === key) g.data.cityId = city.id;
        }
        // Master approval: imported parties, items and ledgers are submitted for approval like any new master (when it is on).
        const approval = APPROVAL_KINDS.includes(kind)
          ? { approvalStatus: masterStatusOnSave({ approvalOn: ({ ...DEFAULT_SETTINGS, ...((await tx.tenant.findUniqueOrThrow({ where: { id: u.tenantId }, select: { settings: true } })).settings as object) }).masterApprovalRequired }), enteredBy: u.userId }
          : {};
        const data = good.map((g) => ({ ...stripHiddenDeep(g.data, keys), ...stamp, ...approval }));
        const table = { parties: tx.party, items: tx.item, ledgers: tx.ledger, cities: tx.city, hsn: tx.hsn }[kind] as unknown as { createMany: (a: object) => Promise<{ count: number }> };
        const r = await table.createMany({ data, skipDuplicates: true });
        if (kind === 'hsn') {
          // Each new code's rate is dated from the start of GST or of its slab, whichever is later (01_DECISIONS #37).
          await tx.$executeRaw`
            INSERT INTO "mst_hsn_rate" ("id", "tenant_id", "hsn_id", "tax_id", "effective_from", "created_by", "updated_by")
            SELECT gen_random_uuid(), h."tenant_id", h."id", h."tax_id", GREATEST(${GST_START_DATE}::date, COALESCE(t."effective_from", ${GST_START_DATE}::date)), ${u.userId}::uuid, ${u.userId}::uuid
            FROM "mst_hsn" h JOIN "mst_tax" t ON t."id" = h."tax_id"
            WHERE h."tenant_id" = ${u.tenantId}::uuid AND NOT EXISTS (SELECT 1 FROM "mst_hsn_rate" r WHERE r."hsn_id" = h."id")`;
        }
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'IMPORT', entity: kind, after: { created: r.count, skipped: rows.length - r.count, newCities: newCities.size } }, tx);
        return r.count;
      });
    }
    return { dryRun, total: rows.length, valid: good.length, duplicates, errors, created };
  }
}

/** splitGst is re-exported for the HSN import's report wording in the web app. */
export { splitGst };

@ApiTags('import')
@Controller('import')
export class ImportController {
  constructor(private svc: ImportService) {}

  /** POST /import/<kind>?dryRun=true to preview; ?dryRun=false to import. Only clean rows are imported. */
  @Post(':kind') @RequirePerm('sys.import.create') @UseInterceptors(FileInterceptor('file', uploadOptions(['xlsx'])))
  run(@CurrentUser() u: AuthUser, @Param('kind') kind: string, @UploadedFile() f: Express.Multer.File, @Query('dryRun') dryRun = 'true') {
    if (!(IMPORT_KINDS as readonly string[]).includes(kind)) {
      throw new BadRequestException({ code: 'UNKNOWN_IMPORT', message: `Import one of: ${IMPORT_KINDS.join(', ')}` });
    }
    checkedUpload(f, ['xlsx']);
    return this.svc.run(u, kind as ImportKind, f.buffer, dryRun !== 'false');
  }
}

@Module({ providers: [ImportService], controllers: [ImportController] })
export class ImportModule {}
