import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { round, STOCK_TYPES, StockType, valuate } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn, exportList, SavedFilterDto, SavedFiltersService } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { StockLedgerService } from './stock-ledger.service';
import { hidesCost, OpeningStockService } from './opening-stock.service';
import { ItemLedgerQuery, OpeningStockActDto, OpeningStockDto, OpeningStockListQuery, StockJournalDto, StockJournalListQuery, StockStatementQuery, UpdateOpeningStockDto, UpdateStockJournalDto } from './stores.dto';
import { StockJournalService } from './stock-journal.service';
import { ItemLedgerRow, ItemLedgerService } from './item-ledger.service';

const STATEMENT = 'stock-statement';
const ITEM_LEDGER = 'item-ledger';

export interface StatementRow {
  itemId: string; itemCode: string; itemName: string; uom: string | null;
  godownId: string; godownCode: string; godownName: string;
  locationId: string | null; locationCode: string | null; locationName: string | null; rejectedLocation: boolean;
  stockType: StockType; stockTypeLabel: string; usable: boolean; qty: number; rate?: number; value?: number;
}

/**
 * Stock Statement (07 D, Phase 3a): stock by item, godown, location and stock type in the branch, as on a date, with
 * its value by the company's valuation method (FIFO or WEIGHTED_AVG, item by item). Read from the stock ledger. A role
 * that hides the purchase rate sees quantities only (no rate, value or total value, also in the export).
 */
@Injectable()
export class StockStatementService {
  constructor(private prisma: PrismaService, private ledger: StockLedgerService, readonly audit: AuditService) {}

  async rows(u: AuthUser, ctx: WorkContext, q: StockStatementQuery): Promise<StatementRow[]> {
    const { tenantId } = u;
    const asOf = q.asOf ? new Date(q.asOf.slice(0, 10)) : undefined;
    let itemIds: string[] | undefined;
    if (q.q?.trim()) {
      const text = q.q.trim();
      itemIds = (await this.prisma.item.findMany({ where: { tenantId, OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] }, select: { id: true }, take: 2000 })).map((i) => i.id);
      if (!itemIds.length) return [];
    }
    let bal = await this.ledger.balances(tenantId, ctx.branchId, { itemId: q.itemId, itemIds, godownId: q.godownId, locationId: q.locationId, stockType: q.stockType, asOf });
    if (q.usableOnly === 'true') bal = bal.filter((b) => b.usable);
    if (!bal.length) return [];
    const [items, godowns, locations] = await Promise.all([
      this.prisma.item.findMany({ where: { tenantId, id: { in: [...new Set(bal.map((b) => b.itemId))] } }, select: { id: true, code: true, name: true, uom: { select: { code: true } } } }),
      this.prisma.godown.findMany({ where: { tenantId, id: { in: [...new Set(bal.map((b) => b.godownId))] } }, select: { id: true, code: true, name: true } }),
      this.prisma.location.findMany({ where: { tenantId, id: { in: bal.map((b) => b.locationId).filter(Boolean) as string[] } }, select: { id: true, code: true, name: true, isRejected: true } }),
    ]);
    const showCost = !hidesCost(u);
    const rates = new Map<string, number>();
    if (showCost) {
      const method = (await this.ledger.settings(this.prisma, tenantId)).stockValuation;
      for (const id of new Set(bal.map((b) => b.itemId))) {
        const moves = await this.prisma.stockLedger.findMany({
          where: { tenantId, branchId: ctx.branchId, itemId: id, ...(asOf ? { txnDate: { lte: asOf } } : {}) }, orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
          select: { id: true, qtyIn: true, qtyOut: true, rate: true, reversesId: true },
        });
        rates.set(id, valuate(method, moves.map((m) => ({ id: m.id, qtyIn: Number(m.qtyIn), qtyOut: Number(m.qtyOut), rate: Number(m.rate), reversesId: m.reversesId }))).rate);
      }
    }
    const out = bal.map((b): StatementRow => {
      const item = items.find((i) => i.id === b.itemId)!;
      const g = godowns.find((x) => x.id === b.godownId)!;
      const loc = b.locationId ? locations.find((x) => x.id === b.locationId) : undefined;
      const rate = rates.get(b.itemId) ?? 0;
      return {
        itemId: b.itemId, itemCode: item.code, itemName: item.name, uom: item.uom?.code ?? null, godownId: g.id, godownCode: g.code, godownName: g.name,
        locationId: b.locationId, locationCode: loc?.code ?? null, locationName: loc?.name ?? null, rejectedLocation: !!loc?.isRejected,
        stockType: b.stockType, stockTypeLabel: STOCK_TYPES[b.stockType] ?? b.stockType, usable: b.usable, qty: b.qty,
        ...(showCost ? { rate, value: round(b.qty * rate, 2) } : {}),
      };
    });
    return out.sort((a, b) => a.itemCode.localeCompare(b.itemCode) || a.godownCode.localeCompare(b.godownCode) || (a.locationCode ?? '').localeCompare(b.locationCode ?? '') || a.stockType.localeCompare(b.stockType));
  }

  async list(u: AuthUser, ctx: WorkContext, q: StockStatementQuery) {
    const p = paging(q);
    const all = await this.rows(u, ctx, q);
    const summary = {
      totalQty: round(all.reduce((s, r) => s + r.qty, 0), 4),
      usableQty: round(all.filter((r) => r.usable).reduce((s, r) => s + r.qty, 0), 4),
      ...(hidesCost(u) ? {} : { totalValue: round(all.reduce((s, r) => s + (r.value ?? 0), 0), 2) }),
    };
    return { ...listPage(all.slice(p.skip, p.skip + p.take), all.length, p), summary };
  }

  columns(u: AuthUser): ExportColumn<StatementRow>[] {
    const cols: ExportColumn<StatementRow>[] = [
      { header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'UOM', field: 'uom' },
      { header: 'Godown', field: 'godownCode' }, { header: 'Location', field: 'locationCode' }, { header: 'Stock type', field: 'stockTypeLabel' },
      { header: 'Usable', field: 'usable', value: (r) => (r.usable ? 'Yes' : 'No') }, { header: 'Quantity', field: 'qty' },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Value', field: 'value' }];
  }
}

@ApiTags('stores')
@Controller('stores/opening-stock')
export class OpeningStockController {
  constructor(private svc: OpeningStockService) {}

  @Get() @RequirePerm('sto.opening_stock.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OpeningStockListQuery) { return this.svc.list(u, ctx, q); }
  /** POST /stores/opening-stock/import?dryRun=true to preview the sheet; ?dryRun=false saves the clean rows as a draft entry. */
  @Post('import') @HttpCode(200) @RequirePerm('sto.opening_stock.create') @UseInterceptors(FileInterceptor('file'))
  import(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @UploadedFile() f: Express.Multer.File, @Query('dryRun') dryRun = 'true', @Query('docDate') docDate?: string) {
    if (!f) throw new BadRequestException({ code: 'FILE_REQUIRED', message: 'Choose an Excel file' });
    if (docDate && !/^\d{4}-\d{2}-\d{2}$/.test(docDate)) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'docDate: use YYYY-MM-DD', fieldErrors: [{ field: 'docDate', message: 'Use YYYY-MM-DD' }] });
    return this.svc.import(u, ctx, f.buffer, dryRun !== 'false', docDate);
  }
  @Get(':id') @RequirePerm('sto.opening_stock.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('sto.opening_stock.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: OpeningStockDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('sto.opening_stock.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateOpeningStockDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sto.opening_stock.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval numbers it and posts it to the stock ledger. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sto.opening_stock.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('sto.opening_stock.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels; a posted entry gets reversing rows in the stock ledger. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sto.opening_stock.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('stores')
@Controller('stores/stock-statement')
export class StockStatementController {
  constructor(private svc: StockStatementService, private filters: SavedFiltersService) {}

  @Get() @RequirePerm('sto.stock.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockStatementQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('sto.stock.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockStatementQuery) {
    return exportList<StatementRow>(this.svc.audit, u, STATEMENT, this.svc.columns(u), async () => this.svc.rows(u, ctx, q), q);
  }
  @Get('saved-filters') @RequirePerm('sto.stock.view') savedFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, STATEMENT); }
  @Post('saved-filters') @RequirePerm('sto.stock.view') saveFilter(@CurrentUser() u: AuthUser, @Body() d: SavedFilterDto) { return this.filters.save(u, STATEMENT, d); }
  @Delete('saved-filters/:id') @RequirePerm('sto.stock.view') deleteFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, STATEMENT, id); }
}

@ApiTags('stores')
@Controller('stores/stock-journal')
export class StockJournalController {
  constructor(private svc: StockJournalService) {}

  @Get() @RequirePerm('sto.stock_journal.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockJournalListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('sto.stock_journal.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('sto.stock_journal.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: StockJournalDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('sto.stock_journal.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateStockJournalDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sto.stock_journal.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval numbers it and posts it to the stock ledger through the AD voucher type. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sto.stock_journal.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('sto.stock_journal.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels; a posted journal gets reversing rows in the stock ledger. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sto.stock_journal.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OpeningStockActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('stores')
@Controller('stores/item-ledger')
export class ItemLedgerController {
  constructor(private svc: ItemLedgerService) {}

  /** One item's ledger rows with running balance (?itemId required; godownId, locationId, stockType, voucherTypeId, from, to). */
  @Get() @RequirePerm('sto.stock.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ItemLedgerQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('sto.stock.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ItemLedgerQuery) {
    return exportList<ItemLedgerRow>(this.svc.audit, u, ITEM_LEDGER, this.svc.columns(u), async () => (await this.svc.report(u, ctx, q)).rows, q);
  }
}

/**
 * StoresModule (04, D): the stock ledger and its services (StockLedgerService, used by Orders and Dispatch and by the
 * later stores slices), Opening Stock, the Stock Journal (3a-2), the Stock Statement and its Item Ledger drill-down (3a-2). Voucher types and locations are masters
 * (ReferenceMastersModule).
 */
@Module({
  imports: [MastersModule],
  providers: [StockLedgerService, OpeningStockService, StockJournalService, StockStatementService, ItemLedgerService, SavedFiltersService],
  controllers: [OpeningStockController, StockJournalController, StockStatementController, ItemLedgerController],
  exports: [StockLedgerService],
})
export class StoresModule {}
