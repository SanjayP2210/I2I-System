import { describe, expect, it } from 'vitest';
import type { Invoice, InvoiceFromOrder } from '@/lib/types';
import { emptyInvoiceForm, formFromInvoice, formFromOrder, invoiceActions, invoiceBody, invoiceLines } from './invoiceForm';

const holder = (...permissions: string[]) => ({ permissions, hiddenFields: [] });

describe('Invoice Entry page', () => {
  it('a new invoice starts from the order: suggested type, addresses and only the lines with quantity left', () => {
    const src = {
      suggestedType: 'GST_OGS', invoiceAddress: 'Sample bill-to', deliveryAddress: null,
      lines: [{ id: 'l1', pending: 2 }, { id: 'l2', pending: 0 }, { id: 'l3', pending: 1.5 }],
    } as unknown as InvoiceFromOrder;
    const f = formFromOrder({ ...emptyInvoiceForm('2026-07-20'), orderId: 'o1' }, src);
    expect(f).toMatchObject({ orderId: 'o1', docDate: '2026-07-20', invoiceType: 'GST_OGS', billToAddress: 'Sample bill-to', shipToAddress: '', qty: { l1: '2', l3: '1.5' } });
  });

  it('a saved invoice fills the form, dates cut to the day and quantities without trailing zeros', () => {
    const inv = {
      orderId: 'o1', invoiceType: 'GST_TAX', docDate: '2026-07-20T00:00:00.000Z', lrDate: null, billToAddress: null, shipToAddress: 'Sample site',
      transporterName: 'Sample Roadways', transporterGstin: null, transportMode: 'ROAD', vehicleNo: null, lrNo: null, remarks: null,
      lines: [{ orderLineId: 'l1', qty: '2.0000' }],
    } as unknown as Invoice;
    expect(formFromInvoice(inv)).toMatchObject({ docDate: '2026-07-20', lrDate: '', shipToAddress: 'Sample site', transportMode: 'ROAD', qty: { l1: '2' } });
  });

  it('sends only lines with a positive quantity, leaves blank fields out and capitalises the transporter GSTIN', () => {
    const f = { ...emptyInvoiceForm('2026-07-20'), orderId: 'o1', invoiceType: 'GST_TAX', transporterGstin: '24aaacs1234f1z5', vehicleNo: '  ', qty: { l1: '2', l2: '', l3: '0', l4: '0.5' } };
    expect(invoiceLines(f)).toEqual([{ orderLineId: 'l1', qty: 2 }, { orderLineId: 'l4', qty: 0.5 }]);
    const body = invoiceBody(f);
    expect(body).toMatchObject({ orderId: 'o1', invoiceType: 'GST_TAX', docDate: '2026-07-20', transporterGstin: '24AAACS1234F1Z5', vehicleNo: undefined });
    expect(body).not.toHaveProperty('rowVersion');
    expect(invoiceBody(f, 4)).toMatchObject({ rowVersion: 4 });
  });

  it('shows only the actions the status allows and the user holds', () => {
    const all = holder('dis.invoice.edit', 'dis.invoice.approve', 'dis.invoice.cancel');
    expect(invoiceActions(all, 'DR')).toEqual(['submit', 'cancel']);
    expect(invoiceActions(all, 'SB')).toEqual(['approve', 'reject', 'cancel']);
    expect(invoiceActions(all, 'AU')).toEqual(['cancel']);
    expect(invoiceActions(all, 'CN')).toEqual([]);
    expect(invoiceActions(holder('dis.invoice.edit'), 'SB')).toEqual([]);
    expect(invoiceActions(null, 'DR')).toEqual([]);
  });
});
