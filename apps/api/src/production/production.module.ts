import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { MastersModule } from '../masters/masters.module';
import { BomService } from './bom.service';
import { OrderBomService } from './order-bom.service';
import { ProdOrderService } from './prod-order.service';
import {
  ActDto, BomDto, BomListQuery, CopyMasterDto, OrderBomDto, OrderBomListQuery, ProdOrderDto, ProdOrderListQuery, ProgressDto, UpdateBomDto, UpdateProdOrderDto,
} from './production.dto';

type Id = string;
const id = () => Param('id', ParseUUIDPipe);

/** Bill of Material at /production/boms (Design). A master BOM is a company master: no branch or year. */
@ApiTags('production')
@Controller('production/boms')
export class BomController {
  constructor(private svc: BomService) {}
  @Get() @RequirePerm('prd.bom.view') list(@CurrentUser() u: AuthUser, @Query() q: BomListQuery) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerm('prd.bom.view') get(@CurrentUser() u: AuthUser, @id() i: Id) { return this.svc.get(u, i); }
  @Post() @RequirePerm('prd.bom.create') create(@CurrentUser() u: AuthUser, @Body() d: BomDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('prd.bom.edit') update(@CurrentUser() u: AuthUser, @id() i: Id, @Body() d: UpdateBomDto) { return this.svc.update(u, i, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('prd.bom.edit') submit(@CurrentUser() u: AuthUser, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, i, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('prd.bom.approve') approve(@CurrentUser() u: AuthUser, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, i, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('prd.bom.approve') reject(@CurrentUser() u: AuthUser, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, i, 'reject', d); }
  /** A new revision of an authorised BOM: back to draft, the authorised version kept. Design only (create right). */
  @Post(':id/revise') @HttpCode(200) @RequirePerm('prd.bom.create') revise(@CurrentUser() u: AuthUser, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, i, 'revise', d); }
}

/** Order BOM at /production/order-boms/:orderId: the copy of the master BOMs for one order, changed by Design. */
@ApiTags('production')
@Controller('production/order-boms')
export class OrderBomController {
  constructor(private svc: OrderBomService) {}
  @Get() @RequirePerm('prd.order_bom.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OrderBomListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('prd.order_bom.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id) { return this.svc.get(u, ctx, i); }
  @Put(':id') @RequirePerm('prd.order_bom.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: OrderBomDto) { return this.svc.update(u, ctx, i, d); }
  @Post(':id/copy-master') @HttpCode(200) @RequirePerm('prd.order_bom.edit') copy(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: CopyMasterDto) { return this.svc.copyMaster(u, ctx, i, d); }
}

/** Production Order List at /production/orders (Production). Fixed paths come before :id. */
@ApiTags('production')
@Controller('production/orders')
export class ProdOrderController {
  constructor(private svc: ProdOrderService) {}
  @Get() @RequirePerm('prd.order.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ProdOrderListQuery) { return this.svc.list(u, ctx, q); }
  /** Orders a production order can be raised for (cleared, in planning), with each product's pending quantity. */
  @Get('eligible') @RequirePerm('prd.order.create') eligible(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.svc.eligible(u, ctx); }
  @Get(':id') @RequirePerm('prd.order.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id) { return this.svc.get(u, ctx, i); }
  @Post() @RequirePerm('prd.order.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ProdOrderDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('prd.order.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: UpdateProdOrderDto) { return this.svc.update(u, ctx, i, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('prd.order.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, ctx, i, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('prd.order.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, ctx, i, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('prd.order.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, ctx, i, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('prd.order.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: ActDto) { return this.svc.act(u, ctx, i, 'cancel', d); }
  /** A progress entry; the first starts production (order to Part Execute), the last completes it. */
  @Post(':id/progress') @HttpCode(200) @RequirePerm('prd.order.edit') progress(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: ProgressDto) { return this.svc.progress(u, ctx, i, d); }
}

/** ProductionModule (04): Bill of Material, Order BOM and Production Order. */
@Module({
  imports: [MastersModule],
  providers: [BomService, OrderBomService, ProdOrderService],
  controllers: [BomController, OrderBomController, ProdOrderController],
})
export class ProductionModule {}
