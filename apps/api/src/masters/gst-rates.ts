import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { effectiveTaxCategory, GST_START_DATE } from '@erp/shared';
import { AuthUser } from '../common/auth';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaClient;
const fail = (code: string, message: string) => new BadRequestException({ code, message });
const day = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** Fields of a standard GST slab that only the vendor changes, by migration (01_DECISIONS #37). */
const LOCKED = ['code', 'name', 'rate', 'effectiveFrom', 'effectiveTo'] as const;

/**
 * A standard slab can only be deactivated or reactivated by a company: any other change is refused with
 * STANDARD_SLAB_LOCKED. Custom slabs (the company's own) are not locked.
 */
export function checkStandardSlab(before: Record<string, unknown> | undefined, dto: Record<string, unknown>) {
  if (!before?.isStandard) return;
  const changed = LOCKED.filter((k) => {
    if (dto[k] === undefined) return false;
    if (k === 'rate') return Number(dto[k]) !== Number(before[k]);
    if (k === 'effectiveFrom' || k === 'effectiveTo') return day(dto[k] as string | null) !== day(before[k] as Date | null);
    return dto[k] !== before[k];
  });
  if (changed.length) {
    throw fail('STANDARD_SLAB_LOCKED', `A standard GST slab is maintained by the vendor: only "active" can change (not ${changed.join(', ')}). Add your own slab for a special rate.`);
  }
}

/** A slab can be given to an HSN code only from a date inside its own validity. */
function checkInForce(tax: { code: string; effectiveFrom: Date | null; effectiveTo: Date | null }, from: string) {
  const f = day(tax.effectiveFrom);
  const t = day(tax.effectiveTo);
  if ((f && from < f) || (t && from > t)) {
    throw fail('TAX_NOT_IN_FORCE', `${tax.code} is in force ${f ?? 'from the start'} to ${t ?? 'today'}: it cannot apply from ${from}`);
  }
}

/**
 * Keeps an HSN/SAC code's dated rates (mst_hsn_rate) in step with its rate (mst_hsn.tax_id, the latest one).
 * New code: its rate applies from rateFrom, by default from the start of GST or of the slab, whichever is later.
 * Changed rate: rateFrom is required and must be after the latest dated rate, so earlier documents keep theirs.
 */
export async function saveHsnRate(tx: Tx, u: AuthUser, hsn: { id: string; taxId: unknown }, dto: Record<string, unknown>, before?: Record<string, unknown>) {
  if (before && before.taxId === hsn.taxId) return;
  const tax = await tx.tax.findFirstOrThrow({ where: { id: hsn.taxId as string, tenantId: u.tenantId } });
  let from = dto.rateFrom as string | null | undefined;
  if (before) {
    if (!from) throw fail('RATE_FROM_REQUIRED', 'Give the date the new GST rate applies from: documents before it keep the old rate');
    const last = await tx.hsnRate.findFirst({ where: { tenantId: u.tenantId, hsnId: hsn.id }, orderBy: { effectiveFrom: 'desc' } });
    if (last && from <= day(last.effectiveFrom)!) {
      throw fail('RATE_FROM_ORDER', `The new rate must apply after ${day(last.effectiveFrom)}, the date of the current rate`);
    }
  } else if (!from) {
    from = [GST_START_DATE, day(tax.effectiveFrom)].filter(Boolean).sort().pop()!;
  }
  from = from.slice(0, 10);
  checkInForce(tax, from);
  await tx.hsnRate.create({ data: { tenantId: u.tenantId, hsnId: hsn.id, taxId: tax.id, effectiveFrom: new Date(from), createdBy: u.userId, updatedBy: u.userId } });
}

/**
 * The GST rate of an HSN/SAC code on a date: the dated rate with the latest effective_from on or before it. Documents
 * (Phase 2) take their rate from here by their own date, so later rate changes never alter them.
 */
export async function hsnRateOn(db: Db, tenantId: string, hsnId: string, on: string) {
  const hsn = await db.hsn.count({ where: { id: hsnId, tenantId } });
  if (!hsn) throw new NotFoundException('HSN/SAC code not found');
  const r = await db.hsnRate.findFirst({
    where: { tenantId, hsnId, isActive: true, effectiveFrom: { lte: new Date(on.slice(0, 10)) } },
    orderBy: { effectiveFrom: 'desc' },
    include: { tax: true },
  });
  if (!r) throw fail('NO_RATE_ON_DATE', `This code has no GST rate on ${on.slice(0, 10)}`);
  return { hsnId, on: on.slice(0, 10), effectiveFrom: day(r.effectiveFrom), tax: r.tax };
}

/** The tax category a document line takes (01 #41): the item's override when set, else its HSN/SAC code's, else Taxable. */
export async function lineTaxCategory(db: Db, tenantId: string, hsnId: string, itemTaxCategory: string | null | undefined) {
  const hsn = await db.hsn.findFirst({ where: { id: hsnId, tenantId }, select: { taxCategory: true } });
  return effectiveTaxCategory(hsn?.taxCategory, itemTaxCategory);
}
