import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import { ADJUSTMENT_DOC_TYPES, yearLockRefusal } from '@erp/shared';
import type { WorkContext } from './auth';

/**
 * Pending documents of earlier years (6a, 17 "Pending documents"): an open order, PO, indent or similar stays valid when
 * its year is closed. Once a year is soft or hard closed, the next years' lists and forms also show its documents that
 * still have work to do (these statuses); finished and cancelled ones stay in their own year. While the old year is
 * open, its documents are worked in that year, as before.
 */
export const PENDING_STATUSES = {
  order: ['B', 'A', 'H', 'PE'], salesDoc: ['DR', 'SB', 'AU', 'RJ'], purchase: ['DR', 'SB', 'AU', 'RJ'], requisition: ['DR', 'OP'],
  production: ['DR', 'SB', 'AU', 'RJ'], gatePass: ['AU'], service: ['DR', 'SB', 'AS', 'RJ'], repair: ['DR', 'SB', 'AU', 'RD', 'RJ'],
} as const;

/** The year filter of a document that carries forward: the working year, plus pending ones of closed earlier years. */
export function yearScope(ctx: WorkContext, pending: readonly string[]) {
  if (!ctx.carriedFy?.length) return { fyCode: ctx.fyCode };
  return { fyCode: { in: [ctx.fyCode, ...ctx.carriedFy] }, NOT: { fyCode: { in: ctx.carriedFy }, status: { notIn: [...pending] } } };
}

type Db = Pick<Prisma.TransactionClient, 'financialYear'>;

/** The open year that starts the day after a date (the last day of the year before it). */
export const nextOpenYear = (db: Db, tenantId: string, yearEnd: Date) =>
  db.financialYear.findFirst({ where: { tenantId, isActive: true, isOpen: true, closeState: 'OPEN', startDate: new Date(yearEnd.getTime() + 86_400_000) } });

/**
 * Refuses a ledger or stock posting whose year (by its code, or by the date it is posted on) is closed: a hard-closed
 * year takes nothing, a soft-closed one only adjustments (YEAR_HARD_CLOSED, YEAR_SOFT_CLOSED). The database trigger
 * year_lock_guard refuses the same, whatever the caller.
 */
export async function assertYearTakes(db: Db, tenantId: string, fyCode: string, date: Date | null, docType: string, field?: string) {
  const years = await db.financialYear.findMany({
    where: { tenantId, closeState: { not: 'OPEN' }, OR: [{ code: fyCode }, ...(date ? [{ startDate: { lte: date }, endDate: { gte: date } }] : [])] }, select: { code: true, closeState: true },
  });
  for (const y of years) {
    const why = yearLockRefusal(y.code, y.closeState, ADJUSTMENT_DOC_TYPES.includes(docType));
    if (why) throw new BadRequestException({ code: why.code, message: why.message, ...(field ? { fieldErrors: [{ field, message: why.message }] } : {}) });
  }
}
