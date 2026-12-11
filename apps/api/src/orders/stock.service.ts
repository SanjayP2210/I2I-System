import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { round } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { StockLedgerService } from '../stores/stock-ledger.service';

type Db = Prisma.TransactionClient | PrismaService;

/**
 * Stock as Order Stock Block sees it (Phase 3a): on-hand is the usable stock of the branch read from the stock ledger
 * (fresh stock outside rejected-stock locations; QC hold and rejected stock never count). Blocks already made count
 * against what is available, so a block is made only up to the usable stock not held by another block.
 */
@Injectable()
export class StockService {
  constructor(private prisma: PrismaService, private ledger: StockLedgerService) {}

  /** Usable on-hand stock of an item in a branch, from the stock ledger. */
  onHand(tenantId: string, branchId: string, itemId: string, db: Db = this.prisma): Promise<number> {
    return this.ledger.usable(tenantId, branchId, itemId, db);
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
