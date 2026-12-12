import { describe, expect, it } from 'vitest';
import { emptyInspection, emptyLine, inspectionActions, inspectionFormError, inspectionPayload } from './inspectionForm';

/** Daily Inspection form rules (3f-2). Invented sample data. */
describe('daily inspection form', () => {
  const base = () => ({ ...emptyInspection('2026-07-10'), itemId: 'item-1', lines: [{ ...emptyLine(), parameter: 'Bore', value: '25.02', result: 'PASS' as const }] });

  it('needs the subject and a named parameter; a failure needs its value', () => {
    expect(inspectionFormError(base())).toBeNull();
    expect(inspectionFormError({ ...base(), itemId: null })).toMatch(/item/);
    expect(inspectionFormError({ ...base(), subject: 'PROCESS' })).toMatch(/process/);
    expect(inspectionFormError({ ...base(), lines: [{ ...emptyLine(), parameter: 'Bore', result: 'FAIL' }] })).toMatch(/Line 1: .*value/);
    expect(inspectionFormError({ ...base(), lines: [] })).toMatch(/at least one/);
  });

  it('sends only the subject\'s own field, and the job card instead of a production order', () => {
    const p = inspectionPayload({ ...base(), subject: 'MACHINE', machineId: 'm-1', jobCardId: 'jc-1', prodOrderId: 'po-1', qty: '5' });
    expect(p).toMatchObject({ subject: 'MACHINE', itemId: null, process: null, machineId: 'm-1', jobCardId: 'jc-1', prodOrderId: null, qty: 5 });
    expect(p.lines[0]).toEqual({ parameter: 'Bore', specification: undefined, value: '25.02', result: 'PASS', remarks: undefined });
  });

  it('the inspector and entry user cannot approve; others with the key can', () => {
    const d = { status: 'SB' as const, inspectorId: 'u1', enteredBy: 'u2' };
    const keys = { permissions: ['qc.inspection.edit', 'qc.inspection.approve', 'qc.inspection.cancel'], hiddenFields: [] };
    expect(inspectionActions({ ...keys, userId: 'u1' }, d)).toEqual(['cancel']);
    expect(inspectionActions({ ...keys, userId: 'u3' }, d)).toEqual(['approve', 'reject', 'cancel']);
    expect(inspectionActions({ ...keys, userId: 'u3' }, { ...d, status: 'DR' })).toEqual(['submit', 'cancel']);
  });
});
