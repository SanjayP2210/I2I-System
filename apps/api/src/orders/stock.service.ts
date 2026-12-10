import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { round } from '@erp/shared';
import { PrismaService } from '../prisma.service';

type Db = Prisma.TransactionClient | PrismaService;

/**
 * Stock as Order Stock Block sees it. On-hand stock comes from the stock ledger, which Phase 3 (purchase and stores)
 * builds; until then onHand returns zero for every item, so nothing can be blocked in production use yet. Blocks
 * already made count against what is available. Phase 3 replaces onHand only; callers stay as they are.
 */
@Injectable()
export class StockService {
  constructor(private prisma: PrismaService) {}

  /** On-hand stock of an item in a branch. Zero until the Phase 3 stock ledger exists. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async onHand(tenantId: string, branchId: string, itemId: string, db: Db = this.prisma): Promise<number> {
    return 0;
  }

  /** Quantity of an item held by active blocks of the branch's orders. */
  async blocked(tenantId: string, branchId: string, itemId: string, db: Db = this.prisma): Promise<number> {
    const r = await db.stockBlock.aggregate({ where: { tenantId, itemId, status: 'ACTIVE', order: { branchId } }, _sum: { qty: true } });
    return Number(r._sum.qty ?? 0);
  }

  /** Free to block: on hand less what active blocks already hold (never below zero). */
  async available(tenantId: string, branchId: string, itemId: string, db: Db = this.prisma): Promise<number> {
    const [onHand, blocked] = await Promise.all([this.onHand(tenantId, branchId, itemId, db), this.blocked(tenantId, branchId, itemId, db)]);
    return Math.max(0, round(onHand - blocked, 4));
  }
}
