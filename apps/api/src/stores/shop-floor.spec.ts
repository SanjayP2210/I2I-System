import {
  ALL_PERMISSIONS, DEFAULT_SERIES, defaultRolePermissions, issueActionRefusal, issueQtyRefusal, issueStockTypeRefusal, jobCardActionRefusal, jobCardCost, materialIssueCost,
  netMaterialCost, pendingIssue, processAmount, processHours, processLineRefusal, produceRefusal, returnableQty, returnQtyRefusal, STANDARD_VOUCHER_TYPES, StockMove, wipQty,
} from '@erp/shared';

/** Phase 3f-1 rules: issue and return quantities, the usable-stock rule, WIP, job costing under both valuation methods, statuses, grants. Invented sample data. */
describe('Phase 3f-1 issue, return, WIP and job card rules', () => {
  describe('issue quantities and usable stock', () => {
    it('issues fresh stock only: QC hold and rejected stock are refused', () => {
      expect(issueStockTypeRefusal('FRESH')).toBeNull();
      expect(issueStockTypeRefusal('QC_HOLD')).toMatch(/QC hold/);
      expect(issueStockTypeRefusal('REJECTED')).toMatch(/never issued/);
    });

    it('refuses more than was asked and more than usable stock unless negative stock is allowed', () => {
      expect(issueQtyRefusal({ qty: 4, requestedQty: 5, usable: 10, allowNegative: false })).toBeNull();
      expect(issueQtyRefusal({ qty: 6, requestedQty: 5, usable: 10, allowNegative: false })).toMatch(/Only 5 was asked/);
      expect(issueQtyRefusal({ qty: 3, requestedQty: null, usable: 2, allowNegative: false })).toMatch(/Only 2 is in usable stock/);
      expect(issueQtyRefusal({ qty: 3, requestedQty: null, usable: 2, allowNegative: true })).toBeNull();
      expect(issueQtyRefusal({ qty: 1, requestedQty: null, usable: -4, allowNegative: false })).toMatch(/Only 0 is in usable stock/);
      expect(issueQtyRefusal({ qty: -1, usable: 5, allowNegative: true })).toMatch(/negative/);
      expect(issueQtyRefusal({ qty: 0, requestedQty: 5, usable: 0, allowNegative: false })).toBeNull(); // a line may wait for stock
    });

    it('what is still to issue and what may come back never go below zero', () => {
      expect(pendingIssue(5, 2)).toBe(3);
      expect(pendingIssue(5, 7)).toBe(0);
      expect(returnableQty(10, 3.5)).toBe(6.5);
      expect(returnableQty(2, 3)).toBe(0);
    });

    it('a return is above zero and within what is still out', () => {
      expect(returnQtyRefusal(2, 3)).toBeNull();
      expect(returnQtyRefusal(4, 3)).toMatch(/Only 3 of the issue/);
      expect(returnQtyRefusal(0, 3)).toMatch(/more than zero/);
    });

    it('a production return of the finished item is within what the job card still has to produce', () => {
      expect(produceRefusal(2, 3, 5)).toBeNull();
      expect(produceRefusal(3, 3, 5)).toMatch(/Only 2 is still to be produced/);
      expect(produceRefusal(0, 0, 5)).toMatch(/more than zero/);
    });
  });

  describe('Stock in WIP', () => {
    it('is issued less returned less what production consumed by the BOM, with scrap', () => {
      expect(wipQty({ issued: 20, returned: 2, perUnit: 4, produced: 3 })).toEqual({ net: 18, consumed: 12, wip: 6 });
      expect(wipQty({ issued: 20, returned: 0, perUnit: 4, scrapPct: 10, produced: 2 })).toEqual({ net: 20, consumed: 8.8, wip: 11.2 });
    });

    it('never consumes more than is out on the floor, and nothing produced consumes nothing', () => {
      expect(wipQty({ issued: 5, returned: 0, perUnit: 4, produced: 3 })).toEqual({ net: 5, consumed: 5, wip: 0 });
      expect(wipQty({ issued: 5, returned: 1, perUnit: 4, produced: 0 })).toEqual({ net: 4, consumed: 0, wip: 4 });
      expect(wipQty({ issued: 2, returned: 3, perUnit: 1, produced: 0 }).net).toBe(0);
    });
  });

  describe('costing', () => {
    // Two receipts of a part: 10 at 100, then 10 at 130.
    const moves: StockMove[] = [
      { id: 'a', qtyIn: 10, qtyOut: 0, rate: 100, reversesId: null },
      { id: 'b', qtyIn: 10, qtyOut: 0, rate: 130, reversesId: null },
    ];

    it('FIFO issues the oldest layers first', () => {
      expect(materialIssueCost('FIFO', moves, 12)).toEqual({ rate: 105, value: 1260 });
      expect(materialIssueCost('FIFO', moves, 5)).toEqual({ rate: 100, value: 500 });
    });

    it('weighted average issues at the average of what is in stock', () => {
      expect(materialIssueCost('WEIGHTED_AVG', moves, 12)).toEqual({ rate: 115, value: 1380 });
      expect(materialIssueCost('WEIGHTED_AVG', moves, 5)).toEqual({ rate: 115, value: 575 });
    });

    it('material cost of a job card line nets issues against returns at their posted cost', () => {
      // Issued 12 (FIFO 1260), 2 came back at the issue's rate 105.
      expect(netMaterialCost([{ qtyIn: 0, qtyOut: 12, value: 1260 }, { qtyIn: 2, qtyOut: 0, value: 210 }])).toEqual({ qty: 10, value: 1050, rate: 105 });
      // A cancelled issue's reversal brings the cost back to nothing.
      expect(netMaterialCost([{ qtyIn: 0, qtyOut: 5, value: 575 }, { qtyIn: 5, qtyOut: 0, value: 575 }])).toEqual({ qty: 0, value: 0, rate: 0 });
    });

    it('process hours come from the times; the amount is hours times the cost per hour', () => {
      expect(processHours('2026-07-20T09:00:00Z', '2026-07-20T12:30:00Z')).toBe(3.5);
      expect(processHours('2026-07-20T12:00:00Z', '2026-07-20T09:00:00Z')).toBe(0);
      expect(processAmount({ startAt: '2026-07-20T09:00:00Z', endAt: '2026-07-20T11:00:00Z', costRate: 450 })).toEqual({ hours: 2, amount: 900 });
      expect(processAmount({ hours: 1.5, costRate: 300 })).toEqual({ hours: 1.5, amount: 450 });
      expect(processLineRefusal({ process: '', costRate: 1 })).toMatch(/Name the process/);
      expect(processLineRefusal({ process: 'Welding', startAt: '2026-07-20T10:00:00Z', endAt: '2026-07-20T09:00:00Z' })).toMatch(/after the start/);
      expect(processLineRefusal({ process: 'Welding', costRate: -1 })).toMatch(/negative/);
    });

    it('the job card shows material, process and overall cost in total and per unit', () => {
      expect(jobCardCost([{ costAmount: 1050 }, { costAmount: 250 }], [{ amount: 900 }, { amount: 450 }], 2)).toEqual({
        materialAmount: 1300, processAmount: 1350, totalAmount: 2650, materialPerUnit: 650, processPerUnit: 675, costPerUnit: 1325,
      });
      expect(jobCardCost([], [], 0).costPerUnit).toBe(0);
    });
  });

  describe('statuses', () => {
    it('issues and returns: edit drafts, approve submitted, cancel unless returned or already on progress', () => {
      expect(issueActionRefusal('DR', 'edit')).toBeNull();
      expect(issueActionRefusal('AU', 'edit')).toMatch(/only a draft or rejected/);
      expect(issueActionRefusal('SB', 'approve')).toBeNull();
      expect(issueActionRefusal('DR', 'approve')).toMatch(/only a submitted/);
      expect(issueActionRefusal('AU', 'cancel')).toBeNull();
      expect(issueActionRefusal('AU', 'cancel', 'Issue', { returned: true })).toMatch(/material came back/);
      expect(issueActionRefusal('AU', 'cancel', 'Return', { finished: true })).toMatch(/production order's progress/);
      expect(issueActionRefusal('CN', 'cancel')).toMatch(/already/);
    });

    it('job cards: process times also on an authorised card; cancel refused once issued or produced', () => {
      expect(jobCardActionRefusal('AU', 'process')).toBeNull();
      expect(jobCardActionRefusal('CL', 'process')).toMatch(/draft or an authorised/);
      expect(jobCardActionRefusal('AU', 'edit')).toMatch(/only a draft or rejected/);
      expect(jobCardActionRefusal('AU', 'cancel')).toBeNull();
      expect(jobCardActionRefusal('AU', 'cancel', { issued: true })).toMatch(/material was issued/);
      expect(jobCardActionRefusal('AU', 'cancel', { produced: true })).toMatch(/produced/);
      expect(jobCardActionRefusal('CL', 'cancel')).toMatch(/no longer/);
    });
  });

  describe('numbering, voucher types and grants', () => {
    it('job cards run per branch; issue and returns post through their voucher types', () => {
      expect(DEFAULT_SERIES.JC).toBe('{T}/{B}/JC/{N:5}/{FY}');
      const vt = (code: string) => STANDARD_VOUCHER_TYPES.find((v) => v.code === code);
      expect(vt('ISP')).toMatchObject({ stockEffect: '-1', docType: 'sto.issue', seriesCode: 'ISP' });
      expect(vt('IR')).toMatchObject({ stockEffect: '1', docType: 'sto.issue_return', seriesCode: 'IR' });
      expect(vt('PR')).toMatchObject({ stockEffect: '1', docType: 'sto.issue_return', seriesCode: 'PR' });
    });

    it('new keys are in the catalog; Production makes job cards and returns, Stores issues and sees job cards; approve stays a control action', () => {
      for (const k of ['prd.jobcard.approve', 'sto.issue_return.approve', 'sto.issue.approve']) expect(ALL_PERMISSIONS).toContain(k);
      const prod = defaultRolePermissions('production');
      expect(prod).toEqual(expect.arrayContaining(['prd.jobcard.create', 'prd.jobcard.edit', 'sto.issue_return.create', 'sto.issue.view']));
      expect(prod).not.toContain('prd.jobcard.approve');
      expect(prod).not.toContain('sto.issue.create');
      const st = defaultRolePermissions('stores');
      expect(st).toEqual(expect.arrayContaining(['sto.issue.create', 'sto.issue_return.create', 'prd.jobcard.view']));
      expect(st).not.toContain('prd.jobcard.create');
      expect(st).not.toContain('sto.issue.approve');
    });
  });
});
