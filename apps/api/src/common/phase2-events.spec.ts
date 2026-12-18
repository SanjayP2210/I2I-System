import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { EVENT_LISTENER_METADATA } from '@nestjs/event-emitter/dist/constants';
import { AppModule } from '../app.module';
import { QuotationHandoff } from '../orders/orders.service';
import { InvoiceClearanceListener } from '../orders/invoice-clearance.service';
import { IndentService } from '../purchase/indent.service';
import { OpenItemService } from '../accounts/open-items.service';

/**
 * Phase 2 close-out: every event Phase 2 raises (04 "Events between modules") has a handler, with a test here, or is
 * documented in 04 as having none yet. The listener map is read from the app's own @OnEvent metadata, so a new
 * listener (Phase 4 open items, Phase 5 warranty) fails this test until 04 and the table below are updated.
 */
const EXPECTED: Record<string, string[]> = {
  'quotation.accepted': ['QuotationHandoff.onAccepted'],
  // 3b: IndentService works out the confirmed order's shortage and raises shortage.calculated.
  'order.confirmed': ['IndentService.onOrderConfirmed', 'InvoiceClearanceListener.onConfirmed'],
  'production.completed': ['InvoiceClearanceListener.onProductionCompleted'],
  'invoice.cleared': [], // DispatchModule: Invoice Entry reads the release directly (04)
  // 4a: AccountsModule posts the sales voucher and the open item; 5a: ServiceModule starts the warranty of its serials. E-invoice is queued in the approval transaction.
  'invoice.issued': ['OpenItemService.onInvoiceIssued', 'WarrantyService.onInvoiceIssued'],
  // 4a: OrdersModule works out what receipts cover for the orders touched (Invoice Clearance).
  'receipt.allocated': ['InvoiceClearanceListener.onReceiptAllocated'],
  // Phase 3b events.
  'shortage.calculated': ['IndentService.onShortageCalculated'], // draft indents for a confirmed order's short lines
  'indent.approved': [], // draft POs are made by Purchase from Pending indents (3c: POST /purchase/orders/from-indents)
  // Phase 3c events.
  'po.approved': [], // Stores pulls the PO's lines into a GRN through Pending PO items (3d: GET /stores/grn/pending-po)
  // Phase 3d events.
  'grn.posted': [], // QualityModule QC inbox (3e): GRN lines on QC hold are read from the GRN directly (QC Pending, GAM from a GRN)
  // Phase 3e events.
  'qc.accepted': [], // StoresModule: the GAM's approval moves the stock in its own transaction; Phase 4 vendor bill reads qc_accepted_qty
  'qc.rejected': [], // AccountsModule debit note draft (Phase 4); the rejection memo is made in the GAM's transaction
};

type Cls = new (...a: never[]) => object;

/** Every provider class reachable from AppModule (static and dynamic modules). */
function providers(): Cls[] {
  const seen = new Set<unknown>();
  const out = new Set<Cls>();
  const walk = (m: unknown) => {
    if (!m || seen.has(m)) return;
    seen.add(m);
    const dyn = m as { module?: unknown; providers?: unknown[]; imports?: unknown[] };
    const mod = typeof m === 'function' ? m : dyn.module;
    const list = [...((mod && Reflect.getMetadata('providers', mod)) ?? []), ...(typeof m === 'function' ? [] : dyn.providers ?? [])];
    for (const p of list) if (typeof p === 'function') out.add(p as Cls);
    for (const i of [...((mod && Reflect.getMetadata('imports', mod)) ?? []), ...(typeof m === 'function' ? [] : dyn.imports ?? [])]) walk(i);
  };
  walk(AppModule);
  return [...out];
}

function listeners(): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const cls of providers()) {
    const proto = cls.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const fn = proto[name];
      if (typeof fn !== 'function') continue;
      const meta: { event: string | string[] }[] = Reflect.getMetadata(EVENT_LISTENER_METADATA, fn) ?? [];
      for (const { event } of meta) for (const e of [event].flat()) (map[e] ??= []).push(`${cls.name}.${name}`);
    }
  }
  return map;
}

describe('Phase 2 events', () => {
  it('each Phase 2 event has exactly the handlers 04 lists', () => {
    const found = listeners();
    for (const [event, handlers] of Object.entries(EXPECTED)) expect([event, (found[event] ?? []).sort()]).toEqual([event, handlers]);
  });

  it('04 documents the events without a listener as having none yet', () => {
    const doc = readFileSync(join(__dirname, '../../../../docs/04_MODULES_AND_EVENTS.md'), 'utf8');
    for (const [event, handlers] of Object.entries(EXPECTED)) {
      const row = doc.split('\n').find((l) => l.startsWith(`| ${event} |`));
      expect(row).toBeDefined();
      if (!handlers.length) expect(row).toMatch(/no listener yet/i);
    }
  });

  describe('quotation.accepted: QuotationHandoff', () => {
    const event = { tenantId: 't1', quotationId: 'q1', docNo: 'QT/1', partyId: 'p1', grandTotal: '100', acceptedBy: 'u1' };
    it('makes the draft order', async () => {
      const orders = { draftFromQuotation: jest.fn().mockResolvedValue({}) };
      const audit = { log: jest.fn() };
      await new QuotationHandoff(orders as never, audit as never).onAccepted(event as never);
      expect(orders.draftFromQuotation).toHaveBeenCalledWith(event);
      expect(audit.log).not.toHaveBeenCalled();
    });
    it('a failure is audited HANDOFF_FAILED and never thrown back to the acceptance', async () => {
      const orders = { draftFromQuotation: jest.fn().mockRejectedValue({ response: { message: 'Party not approved' } }) };
      const audit = { log: jest.fn().mockResolvedValue(undefined) };
      await expect(new QuotationHandoff(orders as never, audit as never).onAccepted(event as never)).resolves.toBeUndefined();
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', userId: 'u1', action: 'HANDOFF_FAILED', entityId: 'q1', reason: 'From quotation QT/1: Party not approved' }));
    });
  });

  describe('order.confirmed and production.completed: InvoiceClearanceListener', () => {
    const make = (open: number, request = jest.fn().mockResolvedValue({ id: 'r1' })) => {
      const prisma = { prodOrder: { count: jest.fn().mockResolvedValue(open) }, invoiceClearance: { update: jest.fn().mockResolvedValue({}) } };
      return { listener: new InvoiceClearanceListener({ request } as never, prisma as never), request, prisma };
    };
    const completed = { tenantId: 't1', prodOrderId: 'po1', docNo: 'PROD/1', orderId: 'o1', orderNo: 'OP/1', completedBy: 'u2' };

    it('order.confirmed opens the order\'s Invoice Clearance request', async () => {
      const { listener, request } = make(0);
      await listener.onConfirmed({ tenantId: 't1', orderId: 'o1', docNo: 'OP/1', clearedBy: 'u1' } as never);
      expect(request).toHaveBeenCalledWith('t1', 'o1', 'u1');
    });
    it('a failure to open the request is logged, not thrown', async () => {
      const { listener } = make(0, jest.fn().mockRejectedValue(new Error('gone')));
      await expect(listener.onConfirmed({ tenantId: 't1', orderId: 'o1', docNo: 'OP/1', clearedBy: 'u1' } as never)).resolves.toBeUndefined();
    });
    it('production.completed marks production complete once no production order of the order is open', async () => {
      const { listener, request, prisma } = make(0);
      await listener.onProductionCompleted(completed as never);
      expect(prisma.prodOrder.count).toHaveBeenCalledWith({ where: { tenantId: 't1', orderId: 'o1', status: { notIn: ['CL', 'CN'] } } });
      expect(request).toHaveBeenCalledWith('t1', 'o1', 'u2');
      expect(prisma.invoiceClearance.update).toHaveBeenCalledWith({ where: { id: 'r1', tenantId: 't1' }, data: { productionCompletedAt: expect.any(Date) } });
    });
    it('production.completed leaves the request alone while another production order is open', async () => {
      const { listener, request, prisma } = make(1);
      await listener.onProductionCompleted(completed as never);
      expect(request).not.toHaveBeenCalled();
      expect(prisma.invoiceClearance.update).not.toHaveBeenCalled();
    });
  });

  describe('invoice.issued: OpenItemService (4a)', () => {
    const issued = { tenantId: 't1', invoiceId: 'i1', docNo: 'INV/2627/0001', orderId: 'o1', branchId: 'b1', gstin: 'G', invoiceTotal: '1180.00', issuedBy: 'u1' };
    const make = (transaction: jest.Mock) => {
      const prisma = { $transaction: transaction };
      const audit = { log: jest.fn().mockResolvedValue({}) };
      const events = { emitAsync: jest.fn().mockResolvedValue([]) };
      return { svc: new OpenItemService(prisma as never, audit as never, {} as never, events as never), audit, events };
    };
    it('posts the invoice in a transaction and raises receipt.allocated when an advance was applied', async () => {
      const ev = { tenantId: 't1', orderIds: ['o1'] };
      const { svc, events } = make(jest.fn().mockResolvedValue(ev));
      await svc.onInvoiceIssued(issued);
      expect(events.emitAsync).toHaveBeenCalledWith('receipt.allocated', ev);
    });
    it('a failure is audited POSTING_FAILED and never thrown back to the issue', async () => {
      const { svc, audit, events } = make(jest.fn().mockRejectedValue({ response: { message: 'Set the sales ledger' } }));
      await expect(svc.onInvoiceIssued(issued)).resolves.toBeUndefined();
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', userId: 'u1', action: 'POSTING_FAILED', entityId: 'i1', reason: 'Invoice INV/2627/0001: Set the sales ledger' }));
      expect(events.emitAsync).not.toHaveBeenCalled();
    });
  });

  describe('receipt.allocated: InvoiceClearanceListener (4a)', () => {
    const e = { tenantId: 't1', branchId: 'b1', partyId: 'p1', userId: 'u1', reason: 'POSTED' as const, receiptIds: ['r1'], orderIds: ['o1', 'o2'], allocations: [] };
    it('works out each order\'s cover again and audits a change', async () => {
      const refreshCover = jest.fn().mockResolvedValueOnce({ before: 0, covered: 2360 }).mockResolvedValueOnce({ before: 50, covered: 50 });
      const audit = { log: jest.fn().mockResolvedValue({}) };
      const prisma = {};
      await new InvoiceClearanceListener({ refreshCover } as never, prisma as never, audit as never).onReceiptAllocated(e);
      expect(refreshCover).toHaveBeenCalledWith(prisma, 't1', 'o1');
      expect(refreshCover).toHaveBeenCalledWith(prisma, 't1', 'o2');
      expect(audit.log).toHaveBeenCalledTimes(1);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'RECEIPTS_COVERED', entityId: 'o1', after: expect.objectContaining({ receiptsCovered: 2360 }) }));
    });
    it('a failure for one order is logged and the others are still done', async () => {
      const refreshCover = jest.fn().mockRejectedValueOnce(new Error('gone')).mockResolvedValueOnce({ before: 0, covered: 10 });
      await expect(new InvoiceClearanceListener({ refreshCover } as never, {} as never, { log: jest.fn() } as never).onReceiptAllocated(e)).resolves.toBeUndefined();
      expect(refreshCover).toHaveBeenCalledTimes(2);
    });
  });

  describe('order.confirmed and shortage.calculated: IndentService (3b)', () => {
    const short = { key: 'b1', source: 'SHORTAGE', itemId: 'i1', orderId: 'o1', prodOrderId: null, required: 4, stock: 1, onOrder: 0, onIndent: 0, shortage: 3, status: 'SHORT' };
    const make = (opts: { calculate?: jest.Mock; transaction?: jest.Mock } = {}) => {
      const prisma = { order: { findFirst: jest.fn().mockResolvedValue({ fyCode: '2627' }) }, $transaction: opts.transaction ?? jest.fn().mockResolvedValue(undefined) };
      const shortage = { calculate: opts.calculate ?? jest.fn().mockResolvedValue({ lines: [short, { ...short, key: 'b2', orderId: 'o9' }, { ...short, key: 'b3', shortage: 0 }] }) };
      const events = { emitAsync: jest.fn().mockResolvedValue([]) };
      const svc = new IndentService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, shortage as never, events as never);
      return { svc, prisma, shortage, events };
    };
    const confirmed = { tenantId: 't1', orderId: 'o1', docNo: 'OP/1', branchId: 'b1', confirmedAmount: '100', clearedBy: 'u1' };

    it('order.confirmed works out the order\'s shortage and raises shortage.calculated with its short lines only', async () => {
      const { svc, shortage, events } = make();
      await svc.onOrderConfirmed(confirmed);
      expect(shortage.calculate).toHaveBeenCalledWith(expect.anything(), 't1', 'b1');
      expect(events.emitAsync).toHaveBeenCalledWith('shortage.calculated', expect.objectContaining({ trigger: 'ORDER_CONFIRMED', orderId: 'o1', userId: 'u1', fyCode: '2627', short: [expect.objectContaining({ key: 'b1', shortage: 3 })] }));
    });
    it('a failure to work out the shortage is logged, not thrown back to the clearance', async () => {
      const { svc, events } = make({ calculate: jest.fn().mockRejectedValue(new Error('down')) });
      await expect(svc.onOrderConfirmed(confirmed)).resolves.toBeUndefined();
      expect(events.emitAsync).not.toHaveBeenCalled();
    });
    it('shortage.calculated raises draft indents only for a confirmed order with short lines', async () => {
      const { svc, prisma } = make();
      const e = { tenantId: 't1', branchId: 'b1', fyCode: '2627', userId: 'u1', orderId: 'o1', short: [{ key: 'b1', source: 'SHORTAGE' as const, itemId: 'i1', orderId: 'o1', prodOrderId: null, shortage: 3 }] };
      await svc.onShortageCalculated({ ...e, trigger: 'LIST' });
      await svc.onShortageCalculated({ ...e, trigger: 'ORDER_CONFIRMED', short: [] });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      await svc.onShortageCalculated({ ...e, trigger: 'ORDER_CONFIRMED' });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
    it('a failure to raise the draft indent is logged, not thrown', async () => {
      const { svc } = make({ transaction: jest.fn().mockRejectedValue(new Error('locked')) });
      await expect(svc.onShortageCalculated({ tenantId: 't1', branchId: 'b1', fyCode: '2627', userId: 'u1', trigger: 'ORDER_CONFIRMED', orderId: 'o1', short: [{ key: 'b1', source: 'SHORTAGE', itemId: 'i1', orderId: 'o1', prodOrderId: null, shortage: 3 }] })).resolves.toBeUndefined();
    });
  });
});
