import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { carryProof, CarryRow, closingStock, outstandingAtClose, STOCK_TYPES, StockMove, StockType, StockValuation } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { listPage, paging } from '../common/list';
import { exportSheets, ExportSheet } from '../common/list-tools';
import { hidesCost } from '../stores/opening-stock.service';
import { BooksService } from './books.service';
import { fail, num, ymd } from './posting.service';
import { OPENING_FIELD } from './reports.service';
import { YearChecksService } from './year-checks.service';
import type { ProofQuery, ProofSection } from './year-close.controller';

type Db = Prisma.TransactionClient;
const r2 = (n: number) => Math.round(n * 100) / 100;
const DAY = 86_400_000;

export const ITEM_KINDS = { RECEIVABLE: 'Receivable', PAYABLE: 'Payable', RECEIPT: 'Receipt on account', PAYMENT: 'Payment on account', DEBIT_NOTE: 'Debit note not adjusted', CREDIT_NOTE: 'Credit note not adjusted' } as const;
type ItemKind = keyof typeof ITEM_KINDS;
interface OpenRow { branchId: string; partyId: string; kind: ItemKind; sourceId: string; docNo: string | null; docDate: Date; dueDate: Date | null; outstanding: number }
interface StockRow { branchId: string; itemId: string; godownId: string; locationId: string | null; stockType: string; qty: number; rate: number; value: number }
interface LayerRow { branchId: string; itemId: string; seq: number; qty: number; rate: number }
type CloseRow = { id: string; fyCode: string; authAt: Date | null };
type ProofRow = CarryRow & Record<string, unknown>;

/**
 * The closing figures of a year (6a) and the proof that the next year opens with them. `ledgersAt`, `openAt` and
 * `stockAt` read the rows up to the year's last day: the hard close freezes what they return, and the proof calls them
 * again to work out the next year's opening. Equal figures on both sides, line by line, are the proof.
 */
@Injectable()
export class YearProofService {
  constructor(private prisma: PrismaService, private audit: AuditService, private books: BooksService, private checker: YearChecksService) {}

  async load(db: Db, u: AuthUser, id: string) {
    const row = await db.yearClose.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException('Year-end close not found');
    return row;
  }

  // ---------------------------------------------------------------- figures as on the year's last day

  /** Each ledger's balance (debit less credit) in a branch; ledgers at zero are left out. */
  async ledgersAt(db: Db, tenantId: string, branchId: string, fy: { code: string; startDate: Date; endDate: Date }) {
    return (await this.books.ledgerSums(this.checker.scope(tenantId, [branchId], fy), undefined, db))
      .map((s) => ({ ledgerId: s.ledgerId, closing: r2(s.earlier + s.opening + s.debit - s.credit) })).filter((l) => l.closing !== 0);
  }

  /** A branch's stock by item, godown, location and type, and each item's FIFO layers. */
  async stockAt(db: Db, tenantId: string, branchId: string, asOf: Date): Promise<{ stock: StockRow[]; layers: LayerRow[] }> {
    const settings = (await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } })).settings as { stockValuation?: StockValuation } | null;
    const rows = await db.stockLedger.findMany({
      where: { tenantId, branchId, txnDate: { lte: asOf } }, orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
      select: { id: true, itemId: true, godownId: true, locationId: true, stockType: true, qtyIn: true, qtyOut: true, rate: true, reversesId: true },
    });
    const byItem = new Map<string, (StockMove & { godownId: string; locationId: string | null; stockType: string })[]>();
    for (const r of rows) {
      const list = byItem.get(r.itemId) ?? byItem.set(r.itemId, []).get(r.itemId)!;
      list.push({ id: r.id, qtyIn: num(r.qtyIn), qtyOut: num(r.qtyOut), rate: num(r.rate), reversesId: r.reversesId, godownId: r.godownId, locationId: r.locationId, stockType: r.stockType });
    }
    const stock: StockRow[] = [];
    const layers: LayerRow[] = [];
    for (const [itemId, moves] of byItem) {
      const c = closingStock(settings?.stockValuation ?? 'WEIGHTED_AVG', moves);
      for (const b of c.buckets) stock.push({ branchId, itemId, ...b });
      c.layers.forEach((l, i) => layers.push({ branchId, itemId, seq: i + 1, ...l }));
    }
    return { stock, layers };
  }

  /** Open bills and money on account as they were open at the close: their own dates are kept, so ageing continues. */
  async openAt(db: Db, tenantId: string, branchIds: string[] | undefined, fy: { code: string; endDate: Date }, closedAt: Date): Promise<OpenRow[]> {
    const end = ymd(fy.endDate);
    const at = closedAt.toISOString();
    const dayAfter = new Date(fy.endDate.getTime() + DAY);
    const base = { tenantId, ...(branchIds ? { branchId: { in: branchIds } } : {}), docDate: { lte: fy.endDate }, fyCode: { lte: fy.code } };
    const date = { select: { docDate: true } } as const;
    const allocations = { select: { amount: true, status: true, allocatedAt: true, releasedAt: true, receipt: date, payment: date, note: date, openItem: date } } as const;
    type A = { amount: Prisma.Decimal; status: string; allocatedAt: Date | null; releasedAt: Date | null; receipt: { docDate: Date } | null; payment: { docDate: Date } | null; note: { docDate: Date } | null; openItem: { docDate: Date } };
    const left = (amount: unknown, list: A[], other: (a: A) => Date | undefined) => outstandingAtClose(num(amount), list.map((a) => ({
      amount: num(a.amount), status: a.status, otherDate: ymd(other(a) ?? fy.endDate), allocatedAt: a.allocatedAt?.toISOString() ?? null, releasedAt: a.releasedAt?.toISOString() ?? null,
    })), end, at);
    const bySource = (a: A) => (a.receipt ?? a.payment ?? a.note)?.docDate;
    const byItem = (a: A) => a.openItem.docDate;
    const doc = { id: true, branchId: true, partyId: true, docNo: true, docDate: true, allocations } as const;
    const [items, receipts, payments, notes] = await Promise.all([
      db.openItem.findMany({ where: { ...base, OR: [{ status: 'OPEN' }, { status: 'SETTLED', updatedAt: { gte: dayAfter } }, { status: 'CANCELLED', cancelledAt: { gte: dayAfter } }] }, select: { ...doc, side: true, dueDate: true, amount: true } }),
      db.receipt.findMany({ where: { ...base, status: 'AU' }, select: { ...doc, amount: true } }),
      db.payment.findMany({ where: { ...base, status: 'AU' }, select: { ...doc, amount: true } }),
      db.note.findMany({ where: { ...base, status: 'AU' }, select: { ...doc, total: true, kind: true } }),
    ]);
    const row = (d: { id: string; branchId: string; partyId: string; docNo: string | null; docDate: Date }, kind: ItemKind, dueDate: Date | null, outstanding: number): OpenRow =>
      ({ branchId: d.branchId, partyId: d.partyId, kind, sourceId: d.id, docNo: d.docNo, docDate: d.docDate, dueDate, outstanding });
    return [
      ...items.map((i) => row(i, i.side === 'P' ? 'PAYABLE' : 'RECEIVABLE', i.dueDate, left(i.amount, i.allocations, bySource))),
      ...receipts.map((r) => row(r, 'RECEIPT', null, left(r.amount, r.allocations, byItem))),
      ...payments.map((r) => row(r, 'PAYMENT', null, left(r.amount, r.allocations, byItem))),
      ...notes.map((n) => row(n, n.kind === 'DEBIT' ? 'DEBIT_NOTE' : 'CREDIT_NOTE', null, left(n.total, n.allocations, byItem))),
    ].filter((x) => x.outstanding !== 0);
  }

  // ---------------------------------------------------------------- the proof

  /**
   * One section of the proof for the user's branches: the frozen closing beside the next year's opening worked out now.
   * Income and expense ledgers open at zero: the closing journal moved them to reserves, so they are in neither column.
   */
  async rows(u: AuthUser, row: CloseRow, section: ProofSection): Promise<ProofRow[]> {
    const { tenantId } = u;
    const branchIds = u.branches.map((b) => b.id);
    const fy = await this.checker.year(this.prisma, tenantId, row.fyCode);
    const where = { tenantId, yearCloseId: row.id, branchId: { in: branchIds } };
    const bCode = (id: string) => u.branches.find((b) => b.id === id)?.code ?? '';
    const itemsOf = async (ids: string[]) => {
      const list = await this.prisma.item.findMany({ where: { tenantId, id: { in: [...new Set(ids)] } }, select: { id: true, code: true, name: true } });
      return (id: string) => { const i = list.find((x) => x.id === id); return { itemCode: i?.code ?? '', itemName: i?.name ?? '' }; };
    };
    if (section === 'ledgers') {
      const closing = (await this.prisma.yearCloseLedger.findMany({ where })).map((l) => ({ key: `${l.branchId}|${l.ledgerId}`, amount: num(l.closing) }));
      const opening = (await Promise.all(branchIds.map(async (b) => (await this.ledgersAt(this.prisma, tenantId, b, fy)).map((l) => ({ key: `${b}|${l.ledgerId}`, amount: l.closing }))))).flat();
      const rows = carryProof(closing, opening);
      const ledgers = await this.prisma.ledger.findMany({ where: { tenantId, id: { in: rows.map((r) => r.key.split('|')[1]) } }, select: { id: true, code: true, name: true, group: true } });
      return rows.map((r) => { const [b, l] = r.key.split('|'); const led = ledgers.find((x) => x.id === l); return { ...r, branchCode: bCode(b), code: led?.code ?? '', name: led?.name ?? '', group: led?.group ?? '' }; })
        .sort((a, b) => a.branchCode.localeCompare(b.branchCode) || a.code.localeCompare(b.code));
    }
    if (section === 'items') {
      const key = (x: { kind: string; sourceId: string }) => `${x.kind}|${x.sourceId}`;
      const frozen = await this.prisma.yearCloseItem.findMany({ where });
      const live = await this.openAt(this.prisma, tenantId, branchIds, fy, row.authAt ?? new Date());
      const info = new Map<string, { branchId: string; partyId: string; kind: string; docNo: string | null; docDate: Date; dueDate: Date | null }>([...live, ...frozen].map((x) => [key(x), x]));
      const parties = await this.prisma.party.findMany({ where: { tenantId, id: { in: [...new Set([...info.values()].map((x) => x.partyId))] } }, select: { id: true, code: true, name: true } });
      return carryProof(frozen.map((f) => ({ key: key(f), amount: num(f.outstanding) })), live.map((f) => ({ key: key(f), amount: f.outstanding }))).map((r) => {
        const x = info.get(r.key)!;
        const p = parties.find((y) => y.id === x.partyId);
        return {
          ...r, branchCode: bCode(x.branchId), kind: ITEM_KINDS[x.kind as ItemKind] ?? x.kind, partyCode: p?.code ?? '', partyName: p?.name ?? '', docNo: x.docNo, docDate: ymd(x.docDate), dueDate: x.dueDate ? ymd(x.dueDate) : null,
          ageDays: Math.round((fy.endDate.getTime() + DAY - x.docDate.getTime()) / DAY),
        };
      }).sort((a, b) => a.branchCode.localeCompare(b.branchCode) || a.kind.localeCompare(b.kind) || a.docDate.localeCompare(b.docDate));
    }
    const live = await Promise.all(branchIds.map((b) => this.stockAt(this.prisma, tenantId, b, fy.endDate)));
    if (section === 'stock') {
      const key = (s: { branchId: string; itemId: string; godownId: string; locationId: string | null; stockType: string }) => [s.branchId, s.itemId, s.godownId, s.locationId ?? '', s.stockType].join('|');
      const rows = carryProof((await this.prisma.yearCloseStock.findMany({ where })).map((s) => ({ key: key(s), amount: num(s.value), qty: num(s.qty) })), live.flatMap((l) => l.stock).map((s) => ({ key: key(s), amount: s.value, qty: s.qty })));
      const parts = rows.map((r) => r.key.split('|'));
      const [item, godowns, locations] = await Promise.all([
        itemsOf(parts.map((p) => p[1])), this.prisma.godown.findMany({ where: { tenantId }, select: { id: true, code: true } }),
        this.prisma.location.findMany({ where: { tenantId, id: { in: parts.map((p) => p[3]).filter(Boolean) } }, select: { id: true, code: true } }),
      ]);
      return rows.map((r, i) => {
        const [b, it, g, l, type] = parts[i];
        return { ...r, branchCode: bCode(b), ...item(it), godownCode: godowns.find((x) => x.id === g)?.code ?? '', locationCode: locations.find((x) => x.id === l)?.code ?? null, stockType: STOCK_TYPES[type as StockType] ?? type };
      }).sort((a, b) => a.branchCode.localeCompare(b.branchCode) || a.itemCode.localeCompare(b.itemCode) || a.godownCode.localeCompare(b.godownCode));
    }
    const key = (l: { branchId: string; itemId: string; seq: number }) => [l.branchId, l.itemId, l.seq].join('|');
    const rows = carryProof((await this.prisma.yearCloseLayer.findMany({ where })).map((l) => ({ key: key(l), amount: r2(num(l.qty) * num(l.rate)), qty: num(l.qty) })), live.flatMap((l) => l.layers).map((l) => ({ key: key(l), amount: r2(l.qty * l.rate), qty: l.qty })));
    const item = await itemsOf(rows.map((r) => r.key.split('|')[1]));
    return rows.map((r) => { const [b, it, seq] = r.key.split('|'); return { ...r, branchCode: bCode(b), ...item(it), layer: Number(seq) }; })
      .sort((a, b) => a.branchCode.localeCompare(b.branchCode) || a.itemCode.localeCompare(b.itemCode) || a.layer - b.layer);
  }

  /** Amounts a role may not see: ledger and bill balances with opening_balance, stock values with the purchase rate. The match stays. */
  private hides(u: AuthUser, section: ProofSection) {
    return section === 'ledgers' || section === 'items' ? u.hiddenFields.includes(OPENING_FIELD) : hidesCost(u);
  }

  private shape<T extends { closing: number; opening: number; difference: number }>(u: AuthUser, section: ProofSection, r: T) {
    if (!this.hides(u, section)) return r;
    const { closing: _c, opening: _o, difference: _d, ...rest } = r;
    return rest;
  }

  /** Each section's line count, differences and totals. */
  async summary(u: AuthUser, row: CloseRow) {
    const sections = [];
    let pass = true;
    for (const section of ['ledgers', 'items', 'stock', 'layers'] as const) {
      const rows = await this.rows(u, row, section);
      const sum = (f: 'closing' | 'opening' | 'difference') => r2(rows.reduce((t, r) => t + r[f], 0));
      const match = rows.every((r) => r.match);
      pass = pass && match;
      sections.push(this.shape(u, section, { section, rows: rows.length, differences: rows.filter((r) => !r.match).length, match, closing: sum('closing'), opening: sum('opening'), difference: sum('difference') }));
    }
    return { pass, sections };
  }

  private async closed(u: AuthUser, id: string) {
    const row = await this.load(this.prisma, u, id);
    if (row.status !== 'HARD') throw fail('NOT_CLOSED', 'The proof is made by the hard close');
    return row;
  }

  async list(u: AuthUser, id: string, q: ProofQuery) {
    const row = await this.closed(u, id);
    const section = q.section ?? 'ledgers';
    const p = paging(q, 50);
    const text = q.q?.trim().toLowerCase();
    const all = await this.rows(u, row, section);
    const rows = all.filter((r) => (q.differencesOnly !== 'true' || !r.match) && (!text || ['code', 'name', 'docNo', 'partyName', 'partyCode', 'itemCode', 'itemName', 'godownCode'].some((f) => String(r[f] ?? '').toLowerCase().includes(text))));
    return {
      ...listPage(rows.slice(p.skip, p.skip + p.take).map((r) => this.shape(u, section, r)), rows.length, p),
      summary: { section, fyCode: row.fyCode, nextFyCode: row.nextFyCode, rows: all.length, differences: all.filter((r) => !r.match).length, pass: all.every((r) => r.match) },
    };
  }

  /** The proof as a workbook: one sheet per section, hidden amounts left out. Audited EXPORT. */
  async export(u: AuthUser, id: string) {
    const row = await this.closed(u, id);
    const tail = (section: ProofSection, qty: boolean) => [
      ...(qty ? [{ header: 'Closing qty', field: 'closingQty' }, { header: 'Opening qty', field: 'openingQty' }] : []),
      ...(this.hides(u, section) ? [] : [{ header: `Closing ${row.fyCode}`, field: 'closing' }, { header: `Opening ${row.nextFyCode}`, field: 'opening' }, { header: 'Difference', field: 'difference' }]),
      { header: 'Agrees', field: 'match', value: (r: { match: boolean }) => (r.match ? 'Yes' : 'No') },
    ];
    const branch = { header: 'Branch', field: 'branchCode' };
    const item = [branch, { header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }];
    const sheets: ExportSheet[] = [
      { name: 'Ledgers', rows: await this.rows(u, row, 'ledgers'), columns: [branch, { header: 'Ledger code', field: 'code' }, { header: 'Ledger', field: 'name' }, { header: 'Group', field: 'group' }, ...tail('ledgers', false)] },
      { name: 'Open items', rows: await this.rows(u, row, 'items'), columns: [branch, { header: 'Kind', field: 'kind' }, { header: 'Party code', field: 'partyCode' }, { header: 'Party', field: 'partyName' }, { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Due', field: 'dueDate' }, { header: 'Age (days)', field: 'ageDays' }, ...tail('items', false)] },
      { name: 'Stock', rows: await this.rows(u, row, 'stock'), columns: [...item, { header: 'Godown', field: 'godownCode' }, { header: 'Location', field: 'locationCode' }, { header: 'Stock type', field: 'stockType' }, ...tail('stock', true)] },
      { name: 'FIFO layers', rows: await this.rows(u, row, 'layers'), columns: [...item, { header: 'Layer', field: 'layer' }, ...tail('layers', true)] },
    ];
    return exportSheets(this.audit, u, 'year-end-proof', sheets, { fyCode: row.fyCode });
  }
}
