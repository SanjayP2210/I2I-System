import { Body, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { stockLevelRefusal } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { exportList } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { MasterApprovalService } from '../masters/master-approval';
import { StoresModule } from '../stores/stores.module';
import { StockLedgerService } from '../stores/stock-ledger.service';
import { ShortageRow, ShortageService } from './shortage.service';
import { fail, IndentService } from './indent.service';
import { RequisitionService } from './requisition.service';
import { PoLineRow, PurchaseOrderService } from './purchase-order.service';
import {
  ActDto, FromIndentsDto, IndentDto, IndentListQuery, PendingIndentQuery, PoDto, PoLinesQuery, PoListQuery, RaiseIndentDto, RequisitionDto, RequisitionListQuery, ShortageQuery,
  StockLevelDto, StockLevelQuery, UpdateIndentDto, UpdatePoDto,
  UpdateRequisitionDto, UpdateStockLevelDto,
} from './purchase.dto';

const ENTITY_LEVEL = 'pur.stock_level';

/**
 * Minimum stock levels (3b; 03 mst_item_stock_level; 12 Stores "Item Master With Min/Max Qty"): minimum, maximum and
 * batch quantity of an approved item in a godown of the working branch. One row per item and godown. Audited, rowVersion.
 */
@Injectable()
export class StockLevelService {
  constructor(private prisma: PrismaService, private audit: AuditService, private masters: MasterApprovalService, private ledger: StockLedgerService) {}

  private include = { item: { select: { id: true, code: true, name: true, uom: { select: { code: true } } } }, godown: { select: { id: true, code: true, name: true } } } as const;

  async list(u: AuthUser, ctx: WorkContext, q: StockLevelQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where: Prisma.ItemStockLevelWhereInput = {
      tenantId: u.tenantId, godown: { branchId: ctx.branchId }, ...(q.godownId ? { godownId: q.godownId } : {}), ...(q.itemId ? { itemId: q.itemId } : {}),
      ...(q.isActive ? { isActive: q.isActive === 'true' } : {}),
      ...(text ? { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.itemStockLevel.findMany({ where, include: this.include, orderBy: [{ item: { code: 'asc' } }], take: p.take, skip: p.skip }),
      this.prisma.itemStockLevel.count({ where }),
    ]);
    const stock = items.length ? await this.ledger.balances(u.tenantId, ctx.branchId, { itemIds: [...new Set(items.map((i) => i.itemId))], stockType: 'FRESH' }) : [];
    return listPage(items.map((r) => ({ ...r, stockQty: stock.filter((b) => b.usable && b.itemId === r.itemId && b.godownId === r.godownId).reduce((s, b) => s + b.qty, 0) })), total, p);
  }

  private async check(tx: Prisma.TransactionClient, u: AuthUser, ctx: WorkContext, dto: StockLevelDto) {
    await this.masters.assertUsable(tx, 'item', u.tenantId, dto.itemId);
    await this.ledger.assertPlace(tx, u.tenantId, ctx.branchId, dto.godownId, null, 'Godown');
    const data = { minQty: dto.minQty, maxQty: dto.maxQty ?? 0, batchQty: dto.batchQty ?? 0 };
    const why = stockLevelRefusal(data);
    if (why) throw fail('INVALID_LEVEL', why, 'maxQty');
    return { itemId: dto.itemId, godownId: dto.godownId, ...data, ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) };
  }

  create(u: AuthUser, ctx: WorkContext, dto: StockLevelDto) {
    return this.prisma.$transaction(async (tx) => {
      const data = await this.check(tx, u, ctx, dto);
      if (await tx.itemStockLevel.count({ where: { tenantId: u.tenantId, itemId: dto.itemId, godownId: dto.godownId } })) throw fail('LEVEL_EXISTS', 'This item already has a level in this godown: change that one', 'itemId');
      const row = await tx.itemStockLevel.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: this.include });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: ENTITY_LEVEL, entityId: row.id, after: data }, tx);
      return row;
    });
  }

  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateStockLevelDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.itemStockLevel.findFirst({ where: { id, tenantId: u.tenantId, godown: { branchId: ctx.branchId } } });
      if (!before) throw new NotFoundException('Stock level not found');
      const data = await this.check(tx, u, ctx, dto);
      if (data.itemId !== before.itemId || data.godownId !== before.godownId) throw fail('LEVEL_FIXED', 'A level keeps its item and godown', 'itemId');
      const res = await tx.itemStockLevel.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: ENTITY_LEVEL, entityId: id, before, after: data }, tx);
      return tx.itemStockLevel.findFirstOrThrow({ where: { tenantId: u.tenantId, id }, include: this.include });
    });
  }
}

@ApiTags('purchase')
@Controller('purchase/shortage')
export class ShortageController {
  constructor(private svc: ShortageService, private indents: IndentService) {}

  /** The Material Shortage List (?orderId, itemId, from, to, status, source, q). Raises shortage.calculated. */
  @Get() @RequirePerm('pur.shortage.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ShortageQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('pur.shortage.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ShortageQuery) {
    return exportList<ShortageRow>(this.svc.audit, u, 'shortage', this.svc.columns(u), async () => this.svc.rows(u, ctx, q), q);
  }
  /** Raise indent: the chosen lines become draft indents (one per order and production order; one for minimum stock). */
  @Post('indents') @RequirePerm('pur.indent.create') raise(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: RaiseIndentDto) { return this.indents.raise(u, ctx, d); }
}

@ApiTags('purchase')
@Controller('purchase/indents')
export class IndentController {
  constructor(private svc: IndentService) {}

  @Get() @RequirePerm('pur.indent.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: IndentListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('pur.indent.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  /** A manual indent (customised parts: a reason, the order, parts added or changed in its BOM or a new part code). */
  @Post() @RequirePerm('pur.indent.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: IndentDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('pur.indent.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateIndentDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('pur.indent.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves through the Approval Rules; the last approval authorises it and raises indent.approved after the commit. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('pur.indent.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('pur.indent.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('pur.indent.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** Revises an authorised indent: revision + 1, back to draft, the number kept and the authorised version in its history. */
  @Post(':id/revise') @HttpCode(200) @RequirePerm('pur.indent.edit') revise(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'revise', d); }
}

@ApiTags('purchase')
@Controller('purchase/stock-levels')
export class StockLevelController {
  constructor(private svc: StockLevelService) {}

  @Get() @RequirePerm('pur.stock_level.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockLevelQuery) { return this.svc.list(u, ctx, q); }
  @Post() @RequirePerm('pur.stock_level.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: StockLevelDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('pur.stock_level.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateStockLevelDto) { return this.svc.update(u, ctx, id, d); }
}

@ApiTags('stores')
@Controller('stores/requisitions')
export class RequisitionController {
  constructor(private svc: RequisitionService) {}

  @Get() @RequirePerm('sto.requisition.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: RequisitionListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('sto.requisition.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('sto.requisition.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: RequisitionDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('sto.requisition.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateRequisitionDto) { return this.svc.update(u, ctx, id, d); }
  /** Sends a draft to Stores (Open). */
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sto.requisition.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Issue (Stores): makes a draft issue for what is still to be issued. Also needs sto.requisition.view. */
  @Post(':id/issue') @HttpCode(200) @RequirePerm('sto.issue.create') issue(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'issue', d); }
  /** Indent: makes a draft indent for what usable stock and open indents do not cover. Also needs sto.requisition.view. */
  @Post(':id/indent') @HttpCode(200) @RequirePerm('pur.indent.create') indent(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'indent', d); }
  @Post(':id/close') @HttpCode(200) @RequirePerm('sto.requisition.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'close', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sto.requisition.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}


@ApiTags('purchase')
@Controller('purchase/orders')
export class PurchaseOrderController {
  constructor(private svc: PurchaseOrderService) {}

  /** ?status (SB: Pending Authorisation, oldest first), vendorId, orderId, q (number, reference, machine, vendor, order or item). */
  @Get() @RequirePerm('pur.po.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PoListQuery) { return this.svc.list(u, ctx, q); }
  /** Approved indent lines of the branch not yet fully on a PO, with the vendor the price master suggests. */
  @Get('pending-indents') @RequirePerm('pur.po.create') pending(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PendingIndentQuery) { return this.svc.pending(u, ctx, q); }
  /** Draft POs from pending indent lines, one per vendor (chosen, else suggested by the price master); partial quantities allowed. */
  @Post('from-indents') @RequirePerm('pur.po.create') fromIndents(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: FromIndentsDto) { return this.svc.fromIndents(u, ctx, d); }
  @Get(':id') @RequirePerm('pur.po.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('pur.po.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: PoDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('pur.po.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdatePoDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('pur.po.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves through the Approval Rules (amount bands); the last approval authorises it and raises po.approved after the commit. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('pur.po.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('pur.po.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels with a reason; its quantity goes back to the indents and the shortage list. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('pur.po.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('purchase')
@Controller('purchase/po-lines')
export class PoLinesController {
  constructor(private svc: PurchaseOrderService) {}

  /** Purchase Lines View: ?vendorId, itemId, orderId, status, pendingOnly, overdue, from, to, q; summary of ordered, received, pending and overdue. */
  @Get() @RequirePerm('pur.po.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PoLinesQuery) { return this.svc.lines(u, ctx, q); }
  @Get('export') @RequirePerm('pur.po.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PoLinesQuery) {
    return exportList<PoLineRow>(this.svc.audit, u, 'po-lines', this.svc.lineColumns(u), (take) => this.svc.lineRows(u, ctx, q, take), q);
  }
}
import { IssueModule } from '../stores/issue.module';
import { ProductionModule } from '../production/production.module';

/**
 * PurchaseModule (04, C): the Material Shortage List, indents (manual, from shortage, from minimum stock, from a
 * requisition, and automatic on order confirmation), minimum stock levels, and Stores' requisitions (they make indents,
 * so they live beside them; the routes are /stores/requisitions); purchase orders and the Purchase Lines View (3c).
 */
@Module({
  imports: [MastersModule, StoresModule, IssueModule, ProductionModule],
  providers: [ShortageService, IndentService, RequisitionService, StockLevelService, PurchaseOrderService],
  controllers: [ShortageController, IndentController, StockLevelController, RequisitionController, PurchaseOrderController, PoLinesController],
  exports: [ShortageService, IndentService, PurchaseOrderService],
})
export class PurchaseModule {}
