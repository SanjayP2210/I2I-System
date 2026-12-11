import {
  ALL_PERMISSIONS, billableQty, DEFAULT_SERIES, defaultRolePermissions, formatDocNo, grnQcQuantities, isUsableStock, memoReturnPending, memoStatusAfterReturn, openPoSupply,
  poReceivedNetOfReopen, qcInwardActionRefusal, qcLineRefusal, qcStockMoves, qcTotals, qcWaiting, rejectionMemoActionRefusal, rejectionReasonRefusal, reopenRefusal,
  RETURN_GATE_PASS, STANDARD_REJECTION_REASONS, STANDARD_VOUCHER_TYPES, supplierRejectionSummary,
} from '@erp/shared';

/** Phase 3e rules: accepted and rejected quantity, stock moves between types, return of rejected goods, the reopen rule, shortage, numbering, grants. Invented sample data. */
describe('QC accepted and rejected quantity', () => {
  it('accepted plus rejected is the quantity inspected, at most what waits for QC (partial inspection allowed)', () => {
    expect(qcLineRefusal({ acceptedQty: 6, rejectedQty: 4, reasonId: 'r', waiting: 10 })).toBeNull();
    expect(qcLineRefusal({ acceptedQty: 3, rejectedQty: 0, waiting: 10 })).toBeNull(); // 7 stays on QC hold
    expect(qcLineRefusal({ acceptedQty: 8, rejectedQty: 3, reasonId: 'r', waiting: 10 })).toMatch(/Only 10 .* 11 cannot/);
    expect(qcLineRefusal({ acceptedQty: 0, rejectedQty: 0, waiting: 10 })).toMatch(/Accept or reject/);
    expect(qcLineRefusal({ acceptedQty: -1, rejectedQty: 2, reasonId: 'r', waiting: 10 })).toMatch(/below zero/);
  });

  it('a rejected quantity needs a reason', () => {
    expect(qcLineRefusal({ acceptedQty: 5, rejectedQty: 1, waiting: 10 })).toMatch(/reason/);
    expect(qcLineRefusal({ acceptedQty: 5, rejectedQty: 1, reasonId: null, waiting: 10 })).toMatch(/reason/);
  });

  it('what waits for QC is taken in less what live GAMs (drafts too) already inspect', () => {
    expect(qcWaiting(10, 4)).toBe(6);
    expect(qcWaiting(10, 12)).toBe(0);
  });

  it('GAM totals and the GRN line\'s QC quantities; the vendor bill covers accepted quantity only', () => {
    expect(qcTotals([{ acceptedQty: 6, rejectedQty: 4 }, { acceptedQty: 2.5, rejectedQty: 0 }])).toEqual({ totalQty: 12.5, totalAccepted: 8.5, totalRejected: 4 });
    expect(grnQcQuantities(10, [{ acceptedQty: 3, rejectedQty: 1 }, { acceptedQty: 2, rejectedQty: 0 }])).toEqual({ qcAcceptedQty: 5, qcRejectedQty: 1, qcPending: 4 });
    expect(billableQty(5, 2)).toBe(3);
    expect(billableQty(5, 5)).toBe(0);
  });
});

describe('QC stock moves between types', () => {
  it('inspected quantity leaves QC hold; accepted becomes fresh stock, rejected becomes rejected stock in a rejected location', () => {
    expect(qcStockMoves(6, 4)).toEqual([
      { stockType: 'QC_HOLD', direction: -1, qty: 10, rejectedLocation: false },
      { stockType: 'FRESH', direction: 1, qty: 6, rejectedLocation: false },
      { stockType: 'REJECTED', direction: 1, qty: 4, rejectedLocation: true },
    ]);
    expect(qcStockMoves(5, 0).map((m) => m.stockType)).toEqual(['QC_HOLD', 'FRESH']);
    expect(qcStockMoves(0, 2).map((m) => m.stockType)).toEqual(['QC_HOLD', 'REJECTED']);
  });

  it('rejected quantity never becomes usable stock', () => {
    for (const m of qcStockMoves(0, 7)) if (m.direction > 0) expect(isUsableStock(m.stockType, m.rejectedLocation)).toBe(false);
    expect(isUsableStock('REJECTED', false)).toBe(false);
    expect(isUsableStock('FRESH', true)).toBe(false);
  });

  it('the GAM posts through the QC voucher type (adjusts); the return gate pass through RTV (-1, the NGP series)', () => {
    expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === 'QC')).toMatchObject({ stockEffect: 'ADJ', seriesCode: 'QC', docType: 'qc.inward' });
    expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === 'RTV')).toMatchObject({ stockEffect: '-1', seriesCode: 'NGP', docType: 'sto.gate_pass' });
    expect(RETURN_GATE_PASS).toMatchObject({ kind: 'NGP', voucher: 'RTV', stockType: 'REJECTED' });
  });
});

describe('GAM and rejection memo statuses', () => {
  it('a GAM is changed in draft or rejected, approved when submitted, cancelled unless its rejection moved on', () => {
    expect(qcInwardActionRefusal('DR', 'edit')).toBeNull();
    expect(qcInwardActionRefusal('AU', 'edit')).toMatch(/only a draft/);
    expect(qcInwardActionRefusal('DR', 'approve')).toMatch(/only a submitted/);
    expect(qcInwardActionRefusal('AU', 'cancel')).toBeNull();
    expect(qcInwardActionRefusal('AU', 'cancel', { returned: true })).toMatch(/return gate pass/);
    expect(qcInwardActionRefusal('AU', 'cancel', { reopened: true })).toMatch(/reopened/);
    expect(qcInwardActionRefusal('CN', 'cancel')).toMatch(/no longer/);
  });

  it('a memo returns goods while some is still to go back, and is reopened once, only against a PO', () => {
    expect(rejectionMemoActionRefusal('AU', 'return', { pendingReturn: 2 })).toBeNull();
    expect(rejectionMemoActionRefusal('AU', 'return', { pendingReturn: 0 })).toMatch(/already on return/);
    expect(rejectionMemoActionRefusal('DR', 'return', { pendingReturn: 2 })).toMatch(/only an authorised/);
    expect(rejectionMemoActionRefusal('AU', 'reopen', { hasPo: true })).toBeNull();
    expect(rejectionMemoActionRefusal('CL', 'reopen', { hasPo: true })).toBeNull();
    expect(rejectionMemoActionRefusal('AU', 'reopen', { hasPo: false })).toMatch(/not received against a purchase order/);
    expect(rejectionMemoActionRefusal('AU', 'reopen', { hasPo: true, reopened: true })).toMatch(/already decided/);
    expect(rejectionMemoActionRefusal('SB', 'reopen', { hasPo: true })).toMatch(/only an authorised/);
  });

  it('a memo closes when all its goods went back and opens again when a return pass is cancelled', () => {
    expect(memoReturnPending(4, 1)).toBe(3);
    expect(memoStatusAfterReturn('AU', 4, 4)).toBe('CL');
    expect(memoStatusAfterReturn('AU', 4, 3)).toBeNull();
    expect(memoStatusAfterReturn('CL', 4, 0)).toBe('AU');
  });
});

describe('Reopen on PO (the buyer decides, never automatic)', () => {
  it('needs a reason and a quantity above zero, at most what was rejected', () => {
    expect(reopenRefusal({ qty: 4, rejectedQty: 4, reason: 'Vendor sends replacement' })).toBeNull();
    expect(reopenRefusal({ qty: 4, rejectedQty: 4 })).toMatch(/reason/);
    expect(reopenRefusal({ qty: 0, rejectedQty: 4, reason: 'x' })).toMatch(/more than zero/);
    expect(reopenRefusal({ qty: 5, rejectedQty: 4, reason: 'x' })).toMatch(/Only 4/);
  });

  it('the PO line counts as received less what was reopened, so it is open again for the replacement', () => {
    expect(poReceivedNetOfReopen(10, 4)).toBe(6);
    expect(poReceivedNetOfReopen(10, 0)).toBe(10);
  });
});

describe('Shortage list after QC', () => {
  const line = { itemId: 'gear', orderId: 'o1', qty: 10 };
  it('goods waiting for QC still count as on order, also on a fully received PO', () => {
    expect(openPoSupply([{ ...line, grnQty: 10, status: 'CL', qcPending: 10 }])).toEqual([{ itemId: 'gear', orderId: 'o1', qty: 10 }]);
  });
  it('a rejection takes them off (the order shows short again)', () => {
    expect(openPoSupply([{ ...line, grnQty: 10, status: 'CL', qcPending: 0 }])).toEqual([]);
  });
  it('a reopen puts the rejected quantity back on order', () => {
    expect(openPoSupply([{ ...line, grnQty: poReceivedNetOfReopen(10, 4), status: 'AU', qcPending: 0 }])).toEqual([{ itemId: 'gear', orderId: 'o1', qty: 4 }]);
  });
  it('drafts and cancelled POs still hold nothing', () => {
    expect(openPoSupply([{ ...line, grnQty: 0, status: 'DR' }, { ...line, grnQty: 0, status: 'CN', qcPending: 3 }])).toEqual([]);
  });
});

describe('Supplier rejection summary and reasons', () => {
  it('counts rejections and sums quantity by vendor, item and reason', () => {
    expect(supplierRejectionSummary([
      { vendorId: 'v1', itemId: 'i1', reasonId: 'dim', qty: 2 }, { vendorId: 'v1', itemId: 'i1', reasonId: 'dim', qty: 3 }, { vendorId: 'v1', itemId: 'i1', reasonId: 'dmg', qty: 1 },
    ])).toEqual([{ vendorId: 'v1', itemId: 'i1', reasonId: 'dim', count: 2, qty: 5 }, { vendorId: 'v1', itemId: 'i1', reasonId: 'dmg', count: 1, qty: 1 }]);
  });
  it('a reason has a short code and a name; every company starts with generic ones', () => {
    expect(rejectionReasonRefusal({ code: 'DIM', name: 'Dimension' })).toBeNull();
    expect(rejectionReasonRefusal({ code: 'bad code', name: 'x' })).toMatch(/code/);
    expect(rejectionReasonRefusal({ code: 'X', name: ' ' })).toMatch(/name/);
    expect(STANDARD_REJECTION_REASONS.length).toBeGreaterThan(0);
  });
});

describe('QC numbering and grants', () => {
  it('GAM {T}/{B}/QC/nnnnn/{FY}; rejection memo {T}/{B}/RJM/nnnnn/{FY}', () => {
    expect(formatDocNo(DEFAULT_SERIES.QC, { tenant: 'SMP', fy: '2627', no: 7, branch: 'HO' })).toBe('SMP/HO/QC/00007/2627');
    expect(formatDocNo(DEFAULT_SERIES.RJM, { tenant: 'SMP', fy: '2627', no: 7, branch: 'HO' })).toBe('SMP/HO/RJM/00007/2627');
  });
  it('Admin holds every new key; Quality works on QC inward, memos and reasons but approves nothing', () => {
    for (const k of ['qc.rejection_reason.view', 'qc.rejection_reason.create', 'qc.rejection_reason.edit']) {
      expect(ALL_PERMISSIONS).toContain(k);
      expect(defaultRolePermissions('admin')).toContain(k);
      expect(defaultRolePermissions('quality')).toContain(k);
    }
    const q = defaultRolePermissions('quality');
    expect(q).toEqual(expect.arrayContaining(['qc.inward.create', 'qc.inward.edit', 'qc.rejection_memo.edit']));
    expect(q).not.toContain('qc.inward.approve');
    expect(defaultRolePermissions('stores')).toContain('qc.rejection_memo.view');
    expect(defaultRolePermissions('purchase')).toContain('qc.rejection_memo.view');
    expect(defaultRolePermissions('purchase')).not.toContain('qc.inward.create');
  });
});
