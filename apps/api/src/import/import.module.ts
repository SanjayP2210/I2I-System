import { BadRequestException, Controller, Get, Injectable, Module, Param, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { LEDGER_GROUPS, PARTY_TYPES, splitGst, GST_START_DATE, DEFAULT_SETTINGS, masterStatusOnSave, nameKey } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { GSTIN_RE } from '../masters/masters.module';
import { hiddenKeys, stripHiddenDeep } from '../common/hidden-fields';
import { checkedUpload, uploadOptions } from '../common/uploads';
import { readRows } from './sheet-reader';
import { allowedValues, buildTemplate, isTemplateKind, toCsv, unknownValue } from './templates';

export interface RowError { row: number; message: string }
export interface ImportReport { dryRun: boolean; total: number; valid: number; duplicates: number; errors: RowError[]; created: number }

export const IMPORT_KINDS = ['customers', 'vendors', 'parties', 'items', 'ledgers', 'cities', 'hsn'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
/** Kinds that are masters under maker-checker (05 Approval model): imported rows are submitted like any new master. */
const APPROVAL_KINDS: readonly ImportKind[] = ['customers', 'vendors', 'parties', 'items', 'ledgers'];
/** customers and vendors load into the party table, with the type fixed by the kind. */
const tableKind = (k: ImportKind): 'parties' | 'items' | 'ledgers' | 'cities' | 'hsn' => (k === 'customers' || k === 'vendors' ? 'parties' : k);

/** The first sheet of an .xlsx or a CSV as rows keyed by lower-cased header (read row by row, with the row limit: sheet-reader.ts). */
export const readSheet = (buf: Buffer): Promise<Record<string, string>[]> => readRows(buf);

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
  /** The names a column accepts, for the message of an unknown value. */
  names: Record<'state' | 'region' | 'industry' | 'payment term' | 'unit' | 'HSN/SAC code', string[]> = { state: [], region: [], industry: [], 'payment term': [], unit: [], 'HSN/SAC code': [] };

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
    l.names = {
      state: states.map((x) => x.name).sort(), region: regions.map((x) => x.name).sort(), industry: industries.map((x) => x.name).sort(),
      'payment term': terms.map((x) => x.code).sort(), unit: uoms.map((x) => x.code).sort(), 'HSN/SAC code': hsn.map((x) => x.code).sort(),
    };
    return l;
  }
}

export type Prepared = { key: string; data: Record<string, unknown>; newCity?: { stateId: string; name: string } };

/** Turns a validated row into data for its table, or an error naming what is missing. */
export function resolve(kind: ImportKind, ok: Record<string, any>, l: Lookups): Prepared | { error: string } {
  switch (tableKind(kind)) {
    case 'parties': {
      let stateId = ok.state ? l.states.get(norm(ok.state)) : undefined;
      if (ok.state && !stateId) return { error: unknownValue('state', ok.state, l.names.state) };
      const gstState = ok.gstin ? l.stateGst.get(ok.gstin.slice(0, 2)) : undefined;
      if (stateId && gstState && stateId !== gstState) return { error: `GSTIN ${ok.gstin} is registered in another state than ${ok.state}` };
      stateId ??= gstState;
      if (ok.city && !stateId) return { error: `city ${ok.city} needs a state (state column or GSTIN)` };
      const paymentTermId = ok.paymentTerm ? l.terms.get(ok.paymentTerm.toUpperCase()) : undefined;
      if (ok.paymentTerm && !paymentTermId) return { error: unknownValue('payment term', ok.paymentTerm, l.names['payment term']) };
      const regionId = ok.region ? l.regions.get(nameKey(ok.region)) : undefined;
      if (ok.region && !regionId) return { error: `${unknownValue('region', ok.region, l.names.region)}; or add it first under Regions` };
      const industryId = ok.industry ? l.industries.get(nameKey(ok.industry)) : undefined;
      if (ok.industry && !industryId) return { error: `${unknownValue('industry', ok.industry, l.names.industry)}; or add it first under Industries` };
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
      if (!uomId) return { error: `unknown unit ${ok.uom}${l.names.unit.length ? `: use one of ${l.names.unit.slice(0, 15).join(', ')}` : ''}` };
      const hsnId = ok.hsn ? l.hsn.get(ok.hsn) : undefined;
      if (ok.hsn && !hsnId) return { error: `unknown HSN/SAC code ${ok.hsn}: add it first under HSN and SAC Codes` };
      return { key: ok.code.toLowerCase(), data: { code: ok.code, name: ok.name, uomId, hsnId, salesRate: ok.salesRate, purchaseRate: ok.purchaseRate } };
    }
    case 'ledgers':
      return { key: ok.code.toLowerCase(), data: { code: ok.code, name: ok.name, group: ok.group, openingBalance: ok.openingBalance } };
    case 'cities': {
      const stateId = l.states.get(norm(ok.state));
      if (!stateId) return { error: unknownValue('state', ok.state, l.names.state) };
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
  customers: (r) => validateParty({ ...r, type: 'CUSTOMER' }), vendors: (r) => validateParty({ ...r, type: 'VENDOR' }), parties: validateParty, items: validateItem, ledgers: validateLedger, cities: validateCity, hsn: validateHsn,
};

@Injectable()
export class ImportService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async existingKeys(kind: ImportKind, tenantId: string): Promise<Set<string>> {
    switch (tableKind(kind)) {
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

    // All or nothing (6g): one row with an error and the file changes nothing. The errors are in the answer, row by row.
    if (!dryRun && errors.length) {
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'IMPORT_REFUSED', entity: kind, after: { rows: rows.length, errors: errors.length } });
      throw new BadRequestException({ code: 'IMPORT_HAS_ERRORS', message: `Nothing was imported: ${errors.length} row(s) have a problem. Correct them and upload the file again`, rows: errors });
    }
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
        const table = { parties: tx.party, items: tx.item, ledgers: tx.ledger, cities: tx.city, hsn: tx.hsn }[tableKind(kind)] as unknown as { createMany: (a: object) => Promise<{ count: number }> };
        const r = await table.createMany({ data, skipDuplicates: true });
        if (tableKind(kind) === 'hsn') {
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
  constructor(private svc: ImportService, private prisma: PrismaService) {}

  /**
   * POST /import/<kind>?dryRun=true to preview; ?dryRun=false to import. All or nothing: any row error refuses the whole
   * file (400 IMPORT_HAS_ERRORS with the rows). ?report=csv answers the row errors as a CSV file (and imports nothing).
   * The file is .xlsx or .csv.
   */
  @Post(':kind') @RequirePerm('sys.import.create') @UseInterceptors(FileInterceptor('file', uploadOptions(['xlsx', 'csv'])))
  async run(@CurrentUser() u: AuthUser, @Param('kind') kind: string, @UploadedFile() f: Express.Multer.File, @Res({ passthrough: true }) res: Response, @Query('dryRun') dryRun = 'true', @Query('report') report?: string) {
    if (!(IMPORT_KINDS as readonly string[]).includes(kind)) {
      throw new BadRequestException({ code: 'UNKNOWN_IMPORT', message: `Import one of: ${IMPORT_KINDS.join(', ')}` });
    }
    checkedUpload(f, ['xlsx', 'csv']);
    if (report === 'csv') {
      const r = await this.svc.run(u, kind as ImportKind, f.buffer, true);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${kind}-import-errors.csv"`);
      return toCsv([['row', 'message'], ...r.errors.map((e) => [String(e.row), e.message])]);
    }
    return this.svc.run(u, kind as ImportKind, f.buffer, dryRun !== 'false');
  }

  /** GET /import/templates/<kind>?format=xlsx|csv|values: the template with the company's allowed values (xlsx: second sheet; values: a CSV of them). */
  @Get('templates/:kind') @RequirePerm('sys.import.create')
  async template(@CurrentUser() u: AuthUser, @Param('kind') kind: string, @Res({ passthrough: true }) res: Response, @Query('format') format = 'xlsx') {
    if (!isTemplateKind(kind)) throw new BadRequestException({ code: 'UNKNOWN_IMPORT', message: 'No template for that kind' });
    if (!['xlsx', 'csv', 'values'].includes(format)) throw new BadRequestException({ code: 'BAD_FORMAT', message: 'format is xlsx, csv or values' });
    const t = await buildTemplate(kind, await allowedValues(this.prisma, u.tenantId), format as 'xlsx' | 'csv' | 'values');
    res.setHeader('Content-Type', t.type);
    res.setHeader('Content-Disposition', `attachment; filename="${t.name}"`);
    return typeof t.body === 'string' ? t.body : new StreamableFile(t.body);
  }
}

@Module({ providers: [ImportService], controllers: [ImportController] })
export class ImportModule {}
