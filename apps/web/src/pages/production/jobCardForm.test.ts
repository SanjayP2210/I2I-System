import { describe, expect, it } from 'vitest';
import { emptyJobCardForm, jobCardActions, jobCardBody, jobCardFormProblem, processPreview } from './jobCardForm';

const user = (permissions: string[]) => ({ permissions, hiddenFields: [] }) as never;

describe('job card form (3f-1)', () => {
  it('needs a production order and a quantity; a sub-assembly names its item', () => {
    const f = emptyJobCardForm('2026-07-21');
    expect(jobCardFormProblem(f)).toMatch(/production order/);
    expect(jobCardFormProblem({ ...f, prodOrderId: 'p' })).toMatch(/quantity/);
    expect(jobCardFormProblem({ ...f, prodOrderId: 'p', qty: '2', jcType: 'SUB_ASSEMBLY' })).toMatch(/sub-assembly item/);
    expect(jobCardFormProblem({ ...f, prodOrderId: 'p', qty: '2' })).toBeNull();
  });

  it('process hours come from the times, else as entered; the amount is hours times the rate', () => {
    expect(processPreview({ process: 'Welding', startAt: '2026-07-21T09:00', endAt: '2026-07-21T10:30', hours: '', costRate: '400', remarks: '' })).toEqual({ hours: 1.5, amount: 600 });
    expect(processPreview({ process: 'Painting', startAt: '', endAt: '', hours: '2', costRate: '250', remarks: '' })).toEqual({ hours: 2, amount: 500 });
  });

  it('sends the item only for a sub-assembly, and process lines with a name', () => {
    const f = { ...emptyJobCardForm('2026-07-21'), prodOrderId: 'p', qty: '2', itemId: 'x', processes: [{ process: 'Painting', startAt: '', endAt: '', hours: '2', costRate: '250', remarks: '' }, { process: ' ', startAt: '', endAt: '', hours: '', costRate: '', remarks: '' }] };
    expect(jobCardBody(f)).toEqual({ docDate: '2026-07-21', jcType: 'IN_HOUSE', prodOrderId: 'p', qty: 2, processes: [{ process: 'Painting', hours: 2, costRate: 250 }] });
    expect(jobCardBody({ ...f, jcType: 'SUB_ASSEMBLY' })).toMatchObject({ itemId: 'x' });
  });

  it('cancel is refused once material was issued or anything produced', () => {
    const base = { status: 'AU' as const, issues: [], completedQty: '0' };
    expect(jobCardActions(user(['prd.jobcard.cancel']), base)).toEqual(['cancel']);
    expect(jobCardActions(user(['prd.jobcard.cancel']), { ...base, issues: [{ id: 'i', docNo: 'ISP/1', status: 'AU' }] })).toEqual([]);
    expect(jobCardActions(user(['prd.jobcard.cancel']), { ...base, completedQty: '1' })).toEqual([]);
  });
});
