import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ageingBucket, ageingBuckets, CUSTOMER_PARTY_TYPES, isProfitAndLoss, natureOf, OPENING_DOC_TYPE, OpenItemSide, AgeingBucket, ageingTotals, daysPastDue, drCr, parseAgeingBuckets } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { fail, num, ymd } from './posting.service';
import type { LedgerViewQuery, PartyBalanceQuery, ReceivablesQuery } from './accounts.dto';

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Role Master hidden field honoured by the Ledger View: with it hidden, balances run from zero (no opening balance). */
export const OPENING_FIELD = 'opening_balance';

export interface ReceivableRow {
  partyId: string; partyCode: string; partyName: string; bills: number; oldestDue: string | null;
  outstanding: number; overdue: number; buckets: Record<string, number>; advance: number; net: number;
}
export interface PartyBalanceRow {
  partyId: string; partyCode: string; partyName: string; ledgerId: string | null; ledgerCode: string | null;
  debit: number; credit: number; balance: number; balanceLabel: string; outstanding: number; advance: number;
}
export interface LedgerViewRow {
  id: string; txnDate: string; voucherCode: string; voucherName: string; docType: string; docId: string; docNo: string | null;
  partyName: string | null; narration: string | null; debit: number; credit: number; balance: number; balanceLabel: string; reversal: boolean;
}

/**
 * Receivables (open items by party with ageing), Party Balance (each customer's ledger balance, open bills and
 * advances) and the Ledger View (a ledger's rows with running balance). Read from acc_open_item, acc_receipt and the
 * append-only acc_ledger_entry, in the working branch. Ageing is as on a date (default today) in buckets of days past
 * due (?buckets=30,60,90). The Ledger View covers the working year by default; a role hiding opening_balance sees the
 * balance run from zero.
 */
@Injectable()
export class AccountsReportService {
  constructor(private prisma: PrismaService, readonly audit: AuditService) {}

  private edges(q: { buckets?: string }) {
    const e = parseAgeingBuckets(q.buckets);
    if (!e) throw fail('INVALID_BUCKETS', 'Ageing buckets are up to 6 rising whole numbers of days, for example 30,60,90', 'buckets');
    return e;
  }

  /**
   * Money on account by party, in the branch: unallocated posted receipts (R); unallocated posted payments and the
   * unadjusted part of posted debit notes (P, what the vendor holds of ours).
   */
  async advances(tenantId: string, branchId: string, partyId?: string, side: OpenItemSide = 'R') {
    const where = { tenantId, branchId, status: 'AU', ...(partyId ? { partyId } : {}) };
    const rows: { partyId: string; amount: number }[] = side === 'R'
      ? (await this.prisma.receipt.findMany({ where, select: { partyId: true, amount: true, allocatedAmount: true } })).map((r) => ({ partyId: r.partyId, amount: num(r.amount) - num(r.allocatedAmount) }))
      : [
        ...(await this.prisma.payment.findMany({ where, select: { partyId: true, amount: true, allocatedAmount: true } })).map((r) => ({ partyId: r.partyId, amount: num(r.amount) - num(r.allocatedAmount) })),
        ...(await this.prisma.note.findMany({ where: { ...where, kind: 'DEBIT' }, select: { partyId: true, total: true, adjustedAmount: true } })).map((r) => ({ partyId: r.partyId, amount: num(r.total) - num(r.adjustedAmount) })),
      ];
    const out = new Map<string, number>();
    for (const r of rows) out.set(r.partyId, r2((out.get(r.partyId) ?? 0) + r.amount));
    return out;
  }

  private partyText(q?: string): Prisma.PartyWhereInput | undefined {
    const text = q?.trim();
    return text ? { OR: [{ name: { contains: text, mode: 'insensitive' } }, { code: { contains: text, mode: 'insensitive' } }] } : undefined;
  }

  // ---------------------------------------------------------------- receivables

  /** Open items by party with ageing: receivables (R, the default) or payables (P, Payables Ageing and Vendor Outstanding). */
  async receivables(u: AuthUser, ctx: WorkContext, q: ReceivablesQuery, side: OpenItemSide = 'R'): Promise<{ rows: ReceivableRow[]; buckets: AgeingBucket[]; asOf: string }> {
    const edges = this.edges(q);
    const asOf = (q.asOf ?? ymd(new Date())).slice(0, 10);
    const party = this.partyText(q.q);
    const items = await this.prisma.openItem.findMany({
      where: { tenantId: u.tenantId, branchId: ctx.branchId, side, status: 'OPEN', ...(q.partyId ? { partyId: q.partyId } : {}), ...(party ? { party } : {}) },
      include: { party: { select: { id: true, code: true, name: true } } },
    });
    const adv = await this.advances(u.tenantId, ctx.branchId, q.partyId, side);
    const byParty = new Map<string, ReceivableRow>();
    for (const it of items) {
      const row = byParty.get(it.partyId) ?? { partyId: it.partyId, partyCode: it.party.code, partyName: it.party.name, bills: 0, oldestDue: null, outstanding: 0, overdue: 0, buckets: {}, advance: 0, net: 0 };
      const owe = r2(num(it.amount) - num(it.settledAmount));
      const due = ymd(it.dueDate);
      row.bills++;
      row.outstanding = r2(row.outstanding + owe);
      if (daysPastDue(due, asOf) > 0) row.overdue = r2(row.overdue + owe);
      if (!row.oldestDue || due < row.oldestDue) row.oldestDue = due;
      byParty.set(it.partyId, row);
    }
    // Parties with an advance and no open bill show too (a credit balance to allocate later).
    const advanceOnly = [...adv.entries()].filter(([pid, a]) => a > 0 && !byParty.has(pid)).map(([pid]) => pid);
    if (advanceOnly.length) {
      const parties = await this.prisma.party.findMany({ where: { tenantId: u.tenantId, id: { in: advanceOnly }, ...(party ?? {}) }, select: { id: true, code: true, name: true } });
      for (const p of parties) byParty.set(p.id, { partyId: p.id, partyCode: p.code, partyName: p.name, bills: 0, oldestDue: null, outstanding: 0, overdue: 0, buckets: {}, advance: 0, net: 0 });
    }
    for (const row of byParty.values()) {
      const mine = items.filter((i) => i.partyId === row.partyId).map((i) => ({ dueDate: ymd(i.dueDate), outstanding: r2(num(i.amount) - num(i.settledAmount)) }));
      row.buckets = ageingTotals(mine, asOf, edges).buckets;
      row.advance = adv.get(row.partyId) ?? 0;
      row.net = r2(row.outstanding - row.advance);
    }
    let rows = [...byParty.values()];
    if (q.overdueOnly === 'true') rows = rows.filter((r) => r.overdue > 0);
    rows.sort((a, b) => b.outstanding - a.outstanding || a.partyName.localeCompare(b.partyName));
    return { rows, buckets: ageingBuckets(edges), asOf };
  }

  async receivablesList(u: AuthUser, ctx: WorkContext, q: ReceivablesQuery, side: OpenItemSide = 'R') {
    const p = paging(q);
    const { rows, buckets, asOf } = await this.receivables(u, ctx, q, side);
    const totals: Record<string, number> = Object.fromEntries(buckets.map((b) => [b.key, r2(rows.reduce((s, r) => s + (r.buckets[b.key] ?? 0), 0))]));
    const sum = (f: 'outstanding' | 'overdue' | 'advance' | 'net') => r2(rows.reduce((s, r) => s + r[f], 0));
    return { ...listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p), summary: { asOf, buckets, totals, outstanding: sum('outstanding'), overdue: sum('overdue'), advance: sum('advance'), net: sum('net') } };
  }

  receivableColumns(buckets: AgeingBucket[]): ExportColumn<ReceivableRow>[] {
    return [
      { header: 'Party code', field: 'partyCode' }, { header: 'Party', field: 'partyName' }, { header: 'Bills', field: 'bills' }, { header: 'Oldest due', field: 'oldestDue' },
      { header: 'Outstanding', field: 'outstanding' }, { header: 'Overdue', field: 'overdue' },
      ...buckets.map((b): ExportColumn<ReceivableRow> => ({ header: b.label, field: `buckets.${b.key}`, value: (r) => r.buckets[b.key] ?? 0, money: true })),
      { header: 'Advance', field: 'advance' }, { header: 'Net', field: 'net' },
    ];
  }

  /** One party's open bills with what each owes, days past due and bucket. */
  async receivableItems(u: AuthUser, ctx: WorkContext, q: ReceivablesQuery, side: OpenItemSide = 'R') {
    if (!q.partyId) throw fail('PARTY_REQUIRED', 'Choose a party', 'partyId');
    const edges = this.edges(q);
    const asOf = (q.asOf ?? ymd(new Date())).slice(0, 10);
    const items = await this.prisma.openItem.findMany({ where: { tenantId: u.tenantId, branchId: ctx.branchId, partyId: q.partyId, side, status: 'OPEN' }, orderBy: [{ dueDate: 'asc' }, { docDate: 'asc' }] });
    const buckets = ageingBuckets(edges);
    return {
      asOf, buckets,
      items: items.map((i) => {
        const due = ymd(i.dueDate);
        const key = ageingBucket(due, asOf, edges);
        return {
          id: i.id, docType: i.docType, docId: i.docId, docNo: i.docNo, docDate: ymd(i.docDate), dueDate: due, orderId: i.orderId, amount: num(i.amount), settledAmount: num(i.settledAmount),
          outstanding: r2(num(i.amount) - num(i.settledAmount)), daysPastDue: Math.max(0, daysPastDue(due, asOf)), bucket: key, bucketLabel: buckets.find((b) => b.key === key)?.label ?? key,
        };
      }),
    };
  }

  // ---------------------------------------------------------------- party balance

  async partyBalances(u: AuthUser, ctx: WorkContext, q: PartyBalanceQuery): Promise<PartyBalanceRow[]> {
    const { tenantId } = u;
    const party = this.partyText(q.q);
    const ledgers = await this.prisma.ledger.findMany({
      // Customers' ledgers (vendors have theirs since 4b: Vendor Outstanding and Vendor Ledger show them).
      where: { tenantId, partyId: q.partyId ? q.partyId : { not: null }, party: { type: { in: [...CUSTOMER_PARTY_TYPES] }, ...(party ?? {}) } },
      select: { id: true, code: true, partyId: true, party: { select: { id: true, code: true, name: true } } },
    });
    const sums = await this.prisma.ledgerEntry.groupBy({ by: ['ledgerId'], where: { tenantId, branchId: ctx.branchId, ledgerId: { in: ledgers.map((l) => l.id) } }, _sum: { debit: true, credit: true } });
    const open = await this.prisma.openItem.findMany({ where: { tenantId, branchId: ctx.branchId, side: 'R', status: 'OPEN', partyId: { in: ledgers.map((l) => l.partyId!) } }, select: { partyId: true, amount: true, settledAmount: true } });
    const adv = await this.advances(tenantId, ctx.branchId, q.partyId);
    const rows = ledgers.map((l): PartyBalanceRow => {
      const s = sums.find((x) => x.ledgerId === l.id);
      const debit = num(s?._sum.debit);
      const credit = num(s?._sum.credit);
      const balance = r2(debit - credit);
      return {
        partyId: l.party!.id, partyCode: l.party!.code, partyName: l.party!.name, ledgerId: l.id, ledgerCode: l.code, debit, credit, balance, balanceLabel: drCr(balance),
        outstanding: r2(open.filter((o) => o.partyId === l.partyId).reduce((t, o) => t + num(o.amount) - num(o.settledAmount), 0)), advance: adv.get(l.partyId!) ?? 0,
      };
    });
    return rows.filter((r) => r.debit || r.credit || r.outstanding || r.advance).sort((a, b) => a.partyName.localeCompare(b.partyName));
  }

  async partyBalanceList(u: AuthUser, ctx: WorkContext, q: PartyBalanceQuery) {
    const p = paging(q);
    const rows = await this.partyBalances(u, ctx, q);
    const sum = (f: 'debit' | 'credit' | 'balance' | 'outstanding' | 'advance') => r2(rows.reduce((s, r) => s + r[f], 0));
    return { ...listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p), summary: { debit: sum('debit'), credit: sum('credit'), balance: sum('balance'), outstanding: sum('outstanding'), advance: sum('advance') } };
  }

  readonly partyBalanceColumns: ExportColumn<PartyBalanceRow>[] = [
    { header: 'Party code', field: 'partyCode' }, { header: 'Party', field: 'partyName' }, { header: 'Ledger', field: 'ledgerCode' },
    { header: 'Debit', field: 'debit' }, { header: 'Credit', field: 'credit' }, { header: 'Balance', field: 'balanceLabel' },
    { header: 'Open bills', field: 'outstanding' }, { header: 'Advance', field: 'advance' },
  ];

  // ---------------------------------------------------------------- ledger view

  /**
   * A ledger's statement (4c-2 rules, the Trial Balance's): the opening is every row before the from date (an income or
   * expense ledger: from the year's first day only, as it starts each year at zero) plus the year's opening balance
   * voucher rows; the rows are the period's, opening vouchers left out; a running balance and the closing. A role
   * hiding opening_balance gets no opening: the balance runs from zero over the period's rows. ?allBranches=true reads
   * every branch the user works in.
   */
  async ledgerView(u: AuthUser, ctx: WorkContext, q: LedgerViewQuery) {
    const { tenantId } = u;
    const ledger = await this.prisma.ledger.findFirst({ where: { id: q.ledgerId, tenantId }, select: { id: true, code: true, name: true, group: true, partyId: true } });
    if (!ledger) throw new NotFoundException('Ledger not found');
    const fy = await this.prisma.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const from = (q.from ?? (fy ? ymd(fy.startDate) : ymd(new Date()))).slice(0, 10);
    const to = (q.to ?? (fy ? ymd(fy.endDate) : ymd(new Date()))).slice(0, 10);
    if (from > to) throw fail('INVALID_DATES', 'The from date is after the to date', 'from');
    const branchIds = q.allBranches === 'true' ? u.branches.map((b) => b.id) : [ctx.branchId];
    const base: Prisma.LedgerEntryWhereInput = { tenantId, branchId: { in: branchIds }, ledgerId: ledger.id, ...(q.voucherTypeId ? { voucherTypeId: q.voucherTypeId } : {}) };
    const hideOpening = u.hiddenFields.includes(OPENING_FIELD);
    let opening = 0;
    if (!hideOpening) {
      const yearOnly = isProfitAndLoss(natureOf(ledger.group)) && fy;
      const [before, ob] = await Promise.all([
        this.prisma.ledgerEntry.aggregate({ where: { ...base, txnDate: { lt: new Date(from), ...(yearOnly ? { gte: fy.startDate } : {}) } }, _sum: { debit: true, credit: true } }),
        this.prisma.ledgerEntry.aggregate({ where: { ...base, docType: OPENING_DOC_TYPE, txnDate: { gte: new Date(from), lte: new Date(to) } }, _sum: { debit: true, credit: true } }),
      ]);
      opening = r2(num(before._sum.debit) - num(before._sum.credit) + num(ob._sum.debit) - num(ob._sum.credit));
    }
    const entries = await this.prisma.ledgerEntry.findMany({
      where: { ...base, docType: { not: OPENING_DOC_TYPE }, txnDate: { gte: new Date(from), lte: new Date(to) } }, orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
      include: { voucherType: { select: { code: true, name: true } }, party: { select: { name: true } } },
    });
    let balance = opening;
    let debit = 0;
    let credit = 0;
    const rows = entries.map((e): LedgerViewRow => {
      const d = num(e.debit);
      const c = num(e.credit);
      balance = r2(balance + d - c);
      debit = r2(debit + d);
      credit = r2(credit + c);
      return {
        id: e.id, txnDate: ymd(e.txnDate), voucherCode: e.voucherType.code, voucherName: e.voucherType.name, docType: e.docType, docId: e.docId, docNo: e.docNo,
        partyName: e.party?.name ?? null, narration: e.narration, debit: d, credit: c, balance, balanceLabel: drCr(balance), reversal: !!e.reversesId,
      };
    });
    return {
      rows,
      summary: {
        ledger, from, to, ...(hideOpening ? {} : { openingBalance: opening, openingLabel: drCr(opening) }), totalDebit: debit, totalCredit: credit,
        closingBalance: balance, closingLabel: drCr(balance),
      },
    };
  }

  async ledgerViewList(u: AuthUser, ctx: WorkContext, q: LedgerViewQuery) {
    const p = paging(q, 100);
    const { rows, summary } = await this.ledgerView(u, ctx, q);
    return { ...listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p), summary };
  }

  readonly ledgerColumns: ExportColumn<LedgerViewRow>[] = [
    { header: 'Date', field: 'txnDate' }, { header: 'Voucher', field: 'voucherName' }, { header: 'Number', field: 'docNo' }, { header: 'Party', field: 'partyName' },
    { header: 'Narration', field: 'narration' }, { header: 'Debit', field: 'debit' }, { header: 'Credit', field: 'credit' }, { header: 'Balance', field: 'balanceLabel' },
    { header: 'Reversal', field: 'reversal', value: (r) => (r.reversal ? 'Yes' : '') },
  ];
}
