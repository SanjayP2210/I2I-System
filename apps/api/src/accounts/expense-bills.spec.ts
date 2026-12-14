import {
  ALL_PERMISSIONS, billLineKindRefusal, billVoucherLines, challanTotal, defaultRolePermissions, EINVOICE_STATUSES, expenseLedgerRefusal, noteApplyRefusal, noteApplySide, noteEinvoiceRequired,
  purchaseVoucherLines, tdsChallanRefusal, tdsReturn, vendorBillKind, vendorBillTotals,
} from '@erp/shared';
import { creditNotePayload, einvoiceDate } from '../integrations/note-einvoice';

/** Phase 4c-1 business rules (packages/shared payables.ts, integrations/note-einvoice.ts), all with invented sample figures. */
describe('Phase 4c-1 rules', () => {
  describe('expense and service lines on a vendor bill', () => {
    it('a GRN line needs its GRN line and no expense ledger', () => {
      expect(billLineKindRefusal({ kind: 'GRN', grnLineId: 'g1' }, 0)).toBeNull();
      expect(billLineKindRefusal({ grnLineId: 'g1' }, 0)).toBeNull(); // GRN is the default kind
      expect(billLineKindRefusal({ kind: 'GRN' }, 0)?.code).toBe('GRN_LINE_REQUIRED');
      expect(billLineKindRefusal({ kind: 'GRN', grnLineId: 'g1', ledgerId: 'l1' }, 1)?.code).toBe('BILL_LINE_KIND');
    });

    it('an expense line names an expense ledger and a description, never an item or a GRN line', () => {
      expect(billLineKindRefusal({ kind: 'EXPENSE', ledgerId: 'l1', description: 'Freight inward' }, 0)).toBeNull();
      expect(billLineKindRefusal({ kind: 'EXPENSE', ledgerId: 'l1', description: 'Freight', grnLineId: 'g1' }, 0)?.code).toBe('EXPENSE_LINE_NO_ITEM');
      expect(billLineKindRefusal({ kind: 'EXPENSE', ledgerId: 'l1', description: 'Freight', itemId: 'i1' }, 0)?.code).toBe('EXPENSE_LINE_NO_ITEM');
      expect(billLineKindRefusal({ kind: 'EXPENSE', description: 'Rent' }, 2)).toEqual(expect.objectContaining({ code: 'EXPENSE_LEDGER_REQUIRED', field: 'lines.2.ledgerId' }));
      expect(billLineKindRefusal({ kind: 'EXPENSE', ledgerId: 'l1', description: '  ' }, 0)?.code).toBe('EXPENSE_DESCRIPTION_REQUIRED');
      expect(billLineKindRefusal({ kind: 'OTHER' }, 0)?.code).toBe('BILL_LINE_KIND');
    });

    it('the expense head is an expense or asset ledger, not a party ledger or a control ledger', () => {
      expect(expenseLedgerRefusal({ id: 'rent', group: 'EXPENSE' }, ['bank'], 0)).toBeNull();
      expect(expenseLedgerRefusal({ id: 'plant', group: 'ASSET' }, ['bank'], 0)).toBeNull();
      expect(expenseLedgerRefusal({ id: 'sales', group: 'INCOME' }, [], 0)?.code).toBe('EXPENSE_LEDGER');
      expect(expenseLedgerRefusal({ id: 'bank', group: 'ASSET' }, ['bank'], 0)?.message).toMatch(/control ledger/);
      expect(expenseLedgerRefusal({ id: 'v1', group: 'LIABILITY', partyId: 'p1' }, [], 0)?.message).toMatch(/party/);
    });

    it('a bill is GOODS with any GRN line, EXPENSE with expense lines only', () => {
      expect(vendorBillKind([{ kind: 'EXPENSE' }, { kind: 'GRN' }])).toBe('GOODS');
      expect(vendorBillKind([{ kind: 'EXPENSE' }])).toBe('EXPENSE');
      expect(vendorBillKind([{}])).toBe('GOODS');
    });

    it('posts each expense ledger its value and purchases the rest; the voucher balances', () => {
      const led = { party: 'vendor', purchase: 'purchase', cgst: 'cgst', sgst: 'sgst', igst: 'igst', roundOff: 'ro', tds: 'tds' };
      // One goods line 10 x 100 and two expense lines (freight 500, rent 2000), GST 18% within the state, TDS 2% on basic.
      const t = vendorBillTotals([{ qty: 10, rate: 100, gstRate: 18 }, { qty: 1, rate: 500, gstRate: 18 }, { qty: 1, rate: 2000, gstRate: 18 }], true, { tdsRatePct: 2 });
      expect(t.basic).toBe(3500);
      const { lines, missing } = billVoucherLines(t, led, [{ ledgerId: 'freight', amount: 500 }, { ledgerId: 'rent', amount: 2000 }]);
      expect(missing).toEqual([]);
      const dr = (id: string) => lines.filter((l) => l.ledgerId === id).reduce((s, l) => s + l.debit, 0);
      const cr = (id: string) => lines.filter((l) => l.ledgerId === id).reduce((s, l) => s + l.credit, 0);
      expect(dr('freight')).toBe(500);
      expect(dr('rent')).toBe(2000);
      expect(dr('purchase')).toBe(1000);
      expect(cr('vendor')).toBe(t.netPayable);
      expect(cr('tds')).toBe(70);
      const sum = lines.reduce((s, l) => s + l.debit - l.credit, 0);
      expect(Math.round(sum * 100) / 100).toBe(0);
    });

    it('an expense-only bill debits no purchases; lines of one ledger are added up', () => {
      const led = { party: 'vendor', purchase: 'purchase', cgst: 'cgst', sgst: 'sgst', igst: 'igst', roundOff: null, tds: null };
      const t = vendorBillTotals([{ qty: 1, rate: 300, gstRate: 0, taxCategory: 'EXEMPT' }, { qty: 2, rate: 100, gstRate: 0, taxCategory: 'EXEMPT' }], false);
      const { lines } = billVoucherLines(t, led, [{ ledgerId: 'power', amount: 300 }, { ledgerId: 'power', amount: 200 }]);
      expect(lines).toEqual([{ ledgerId: 'power', debit: 500, credit: 0 }, { ledgerId: 'vendor', debit: 0, credit: 500 }]);
    });

    it('a goods-only bill posts as before', () => {
      const led = { party: 'vendor', purchase: 'purchase', cgst: 'cgst', sgst: 'sgst', igst: 'igst', roundOff: null, tds: null };
      const t = vendorBillTotals([{ qty: 2, rate: 50, gstRate: 12 }], false);
      expect(billVoucherLines(t, led, [])).toEqual(purchaseVoucherLines(t, led));
    });
  });

  describe("a note's leftover applied to other bills", () => {
    const outstanding = { b1: 400, b2: 250 };
    it('a debit note settles vendor bills (P), a credit note customer invoices (R)', () => {
      expect(noteApplySide('DEBIT')).toBe('P');
      expect(noteApplySide('CREDIT')).toBe('R');
    });

    it('only a posted note with something unadjusted', () => {
      expect(noteApplyRefusal({ status: 'DR', total: 500, adjusted: 0 }, [{ openItemId: 'b1', amount: 100 }], outstanding)?.code).toBe('INVALID_STATUS');
      expect(noteApplyRefusal({ status: 'AU', total: 500, adjusted: 500 }, [{ openItemId: 'b1', amount: 100 }], outstanding)?.code).toBe('NOTHING_TO_ALLOCATE');
      expect(noteApplyRefusal({ status: 'AU', total: 500, adjusted: 200 }, [], outstanding)?.code).toBe('NOTHING_TO_ALLOCATE');
    });

    it('never above what is left on the note or what a bill owes', () => {
      expect(noteApplyRefusal({ status: 'AU', total: 500, adjusted: 200 }, [{ openItemId: 'b1', amount: 300 }], outstanding)).toBeNull();
      expect(noteApplyRefusal({ status: 'AU', total: 500, adjusted: 200 }, [{ openItemId: 'b1', amount: 200 }, { openItemId: 'b2', amount: 150 }], outstanding)?.code).toBe('OVER_ALLOCATED');
      expect(noteApplyRefusal({ status: 'AU', total: 900, adjusted: 0 }, [{ openItemId: 'b2', amount: 300 }], outstanding)?.code).toBe('ABOVE_OUTSTANDING');
      expect(noteApplyRefusal({ status: 'AU', total: 900, adjusted: 0 }, [{ openItemId: 'other', amount: 10 }], outstanding)?.code).toBe('OPEN_ITEM_NOT_FOUND');
    });
  });

  describe('credit note e-invoice', () => {
    const gspOn = { enabled: true, provider: 'FAKE' };
    it('a credit note of a registered customer needs an IRN; a debit note never', () => {
      expect(noteEinvoiceRequired(gspOn, 'CREDIT', '24AAAAA0000A1Z5')).toBe(true);
      expect(noteEinvoiceRequired(gspOn, 'CREDIT', null)).toBe(false);
      expect(noteEinvoiceRequired(gspOn, 'DEBIT', '24AAAAA0000A1Z5')).toBe(false);
      expect(noteEinvoiceRequired({ enabled: false, provider: 'FAKE' }, 'CREDIT', '24AAAAA0000A1Z5')).toBe(false);
      expect(Object.keys(EINVOICE_STATUSES)).toContain('PENDING');
    });

    it('builds a CRN payload with the invoice it reduces and the seller GSTIN of that invoice', () => {
      const p = creditNotePayload({
        docNo: 'T/CRN/00001/26-27', docDate: new Date('2026-12-10'), basic: '1000.00', cgstTotal: '90.00', sgstTotal: '90.00', igstTotal: 0, total: '1180.00',
        party: { gstin: '24BBBBB1111B1Z5', name: 'Sample Customer Pvt Ltd', stateCode: '24' },
        lines: [{ seq: 1, hsnCode: '8481', qty: '2', rate: '500', amount: '1000', gstRate: '18', cgstAmount: '90', sgstAmount: '90', igstAmount: '0' }],
        invoice: { docNo: 'T/INV/00007/26-27', docDate: new Date('2026-11-30'), gstin: '24AAAAA0000A1Z5' },
      });
      expect(p.DocDtls).toEqual({ Typ: 'CRN', No: 'T/CRN/00001/26-27', Dt: '10/12/2026' });
      expect(p.SellerDtls.Gstin).toBe('24AAAAA0000A1Z5');
      expect(p.BuyerDtls).toEqual({ Gstin: '24BBBBB1111B1Z5', LglNm: 'Sample Customer Pvt Ltd', Pos: '24' });
      expect(p.RefDtls).toEqual({ PrecDocDtls: [{ InvNo: 'T/INV/00007/26-27', InvDt: '30/11/2026' }] });
      expect(p.ItemList[0]).toEqual(expect.objectContaining({ HsnCd: '8481', Qty: 2, AssAmt: 1000, TotItemVal: 1180 }));
      expect(p.ValDtls).toEqual({ AssVal: 1000, CgstVal: 90, SgstVal: 90, IgstVal: 0, RndOffAmt: 0, TotInvVal: 1180 });
      expect(p.EwbDtls).toBeUndefined();
      expect(einvoiceDate(new Date('2027-01-05'))).toBe('05/01/2027');
    });
  });

  describe('TDS challans and the return', () => {
    const ok = { sectionCode: '194C', periodFrom: '2026-11-01', periodTo: '2026-11-30', challanNo: '00123', challanDate: '2026-12-05', bsrCode: '0510001', paidOn: '2026-12-05', tdsAmount: 1500, interest: 0, fee: 0 };
    it('a challan needs the section, number, a 7-digit BSR code, a period and the TDS paid', () => {
      expect(tdsChallanRefusal(ok)).toBeNull();
      expect(tdsChallanRefusal({ ...ok, bsrCode: '12345' })?.code).toBe('BSR_CODE');
      expect(tdsChallanRefusal({ ...ok, challanNo: ' ' })?.code).toBe('CHALLAN_NO_REQUIRED');
      expect(tdsChallanRefusal({ ...ok, sectionCode: '' })?.code).toBe('TDS_SECTION_REQUIRED');
      expect(tdsChallanRefusal({ ...ok, periodTo: '2026-10-31' })?.code).toBe('INVALID_DATES');
      expect(tdsChallanRefusal({ ...ok, paidOn: '2026-10-01' })?.code).toBe('INVALID_DATES');
      expect(tdsChallanRefusal({ ...ok, tdsAmount: 0 })?.code).toBe('CHALLAN_AMOUNT');
      expect(tdsChallanRefusal({ ...ok, interest: 1.234 })?.code).toBe('CHALLAN_AMOUNT');
      expect(challanTotal({ tdsAmount: 1500, interest: 22.5, fee: 200 })).toBe(1722.5);
    });

    it('each deduction takes the challan of its section whose period holds the date; sections show what is left to deposit', () => {
      const d = (docNo: string, sectionCode: string, docDate: string, tds: number) => ({ docType: 'BILL', docId: docNo, docNo, docDate, partyCode: 'V1', partyName: 'Sample Vendor', pan: 'AAAAA1111A', sectionCode, ratePct: 2, base: tds * 50, tds });
      const deductions = [d('PB1', '194C', '2026-11-10', 100), d('PB2', '194C', '2026-11-20', 50), d('PB3', '194C', '2026-12-02', 40), d('PB4', '194J', '2026-11-15', 300)];
      const challans = [
        { id: 'c1', sectionCode: '194C', periodFrom: '2026-11-01', periodTo: '2026-11-30', challanNo: '00011', challanDate: '2026-12-05', bsrCode: '0510001', paidOn: '2026-12-05', tdsAmount: 150 },
        { id: 'c2', sectionCode: '194J', periodFrom: '2026-11-01', periodTo: '2026-11-30', challanNo: '00012', challanDate: '2026-12-06', bsrCode: '0510001', paidOn: '2026-12-06', tdsAmount: 250 },
      ];
      const r = tdsReturn(deductions, challans);
      expect(r.rows.map((x) => x.challanNo)).toEqual(['00011', '00011', null, '00012']);
      expect(r.rows[0]).toEqual(expect.objectContaining({ bsrCode: '0510001', challanDate: '2026-12-05', paidOn: '2026-12-05' }));
      expect(r.sections).toEqual([
        { sectionCode: '194C', deductions: 3, base: 9500, deducted: 190, deposited: 150, difference: 40, challans: 1 },
        { sectionCode: '194J', deductions: 1, base: 15000, deducted: 300, deposited: 250, difference: 50, challans: 1 },
      ]);
      // The deductions in the return add up to the TDS report's total.
      expect(r.sections.reduce((s, x) => s + x.deducted, 0)).toBe(deductions.reduce((s, x) => s + x.tds, 0));
    });
  });

  describe('permission keys', () => {
    it('every 4c-1 key is in the catalog, held by Admin, and the working ones by Accounts', () => {
      const keys = ['acc.tds_challan.view', 'acc.tds_challan.create', 'acc.tds_challan.edit', 'acc.tds_challan.export', 'acc.tds_return.view', 'acc.tds_return.export', 'acc.note_einvoice.view', 'acc.note_einvoice.create'];
      for (const k of keys) expect(ALL_PERMISSIONS).toContain(k);
      expect(defaultRolePermissions('admin')).toEqual(expect.arrayContaining(keys));
      expect(defaultRolePermissions('accounts')).toEqual(expect.arrayContaining(keys));
      expect(defaultRolePermissions('sales')).not.toContain('acc.tds_return.view');
    });
  });
});
