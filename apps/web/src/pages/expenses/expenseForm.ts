import { claimLineAmount, claimLineRefusal, claimTotal, EXPENSE_CLAIM_TYPES, ExpenseClaimType, ExpensePaymentState, ExpenseStatus, tourRefusal } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import { FlowAct, flowActions, Ref } from '../service/aftersalesForm';

export interface ExpenseLineForm { lineDate: string; description: string; ledgerId: string | null; ledger: Ref | null; amount: string; km: string; ratePerKm: string; fromPlace: string; toPlace: string; mode: string }
export interface ExpenseForm { docDate: string; payeePartyId: string | null; payee: Ref | null; purpose: string; tourFrom: string; tourTo: string; vehicleNo: string; tourAdvanceId: string | null; remarks: string; lines: ExpenseLineForm[] }
export interface ExpenseClaim {
  id: string; rowVersion: number; docNo: string; docDate: string; claimType: ExpenseClaimType; status: ExpenseStatus; reason: string | null; purpose: string; tourFrom: string | null; tourTo: string | null; vehicleNo: string | null; remarks: string | null; total: string;
  userId: string; user: { id: string; fullName: string; reportsToId: string | null }; enteredBy: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null; reportingHeadName: string | null; waitingFor: string | null; mine: boolean;
  payeeParty: Ref; tourAdvance: { id: string; docNo: string; total: string; status: string } | null; advanceBills: { id: string; docNo: string; status: string; total: string }[]; branch?: { code: string; name: string };
  owed: { amount: number; paid: number; state: ExpensePaymentState } | null; paid?: number; paymentState?: ExpensePaymentState | null;
  lines: { id: string; seq: number; lineDate: string | null; description: string; ledger: Ref | null; fromPlace: string | null; toPlace: string | null; mode: string | null; qty: string; rate: string; amount: string }[];
  postings?: { id: string; ledgerCode: string; ledgerName: string; debit: string; credit: string; reversal: boolean }[];
}

export const emptyLine = (today: string): ExpenseLineForm => ({ lineDate: today, description: '', ledgerId: null, ledger: null, amount: '', km: '', ratePerKm: '', fromPlace: '', toPlace: '', mode: '' });
export const emptyExpense = (today: string): ExpenseForm => ({ docDate: today, payeePartyId: null, payee: null, purpose: '', tourFrom: '', tourTo: '', vehicleNo: '', tourAdvanceId: null, remarks: '', lines: [] });
export const toExpenseForm = (d: ExpenseClaim): ExpenseForm => ({
  docDate: d.docDate.slice(0, 10), payeePartyId: d.payeeParty.id, payee: d.payeeParty, purpose: d.purpose, tourFrom: (d.tourFrom ?? '').slice(0, 10), tourTo: (d.tourTo ?? '').slice(0, 10), vehicleNo: d.vehicleNo ?? '', tourAdvanceId: d.tourAdvance?.id ?? null, remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({
    lineDate: (l.lineDate ?? '').slice(0, 10), description: l.description, ledgerId: l.ledger?.id ?? null, ledger: l.ledger, amount: d.claimType === 'PETROL' ? '' : String(Number(l.amount)), km: d.claimType === 'PETROL' ? String(Number(l.qty)) : '',
    ratePerKm: d.claimType === 'PETROL' ? String(Number(l.rate)) : '', fromPlace: l.fromPlace ?? '', toPlace: l.toPlace ?? '', mode: l.mode ?? '',
  })),
});

const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
const opt = (v: string) => (v.trim() ? v.trim() : undefined);
const lineInput = (l: ExpenseLineForm) => ({ lineDate: l.lineDate || null, description: l.description, ledgerId: l.ledgerId, amount: num(l.amount), km: num(l.km), ratePerKm: num(l.ratePerKm), mode: opt(l.mode) });

export const expenseTotal = (type: ExpenseClaimType, f: ExpenseForm) => claimTotal(f.lines.map((l) => ({ amount: claimLineAmount(type, lineInput(l)).amount })));

/** The first thing wrong with the form, or null (the API checks the same rules, and the expense heads). */
export function expenseFormError(type: ExpenseClaimType, f: ExpenseForm): string | null {
  if (!f.payeePartyId) return "Choose the employee's account (a vendor party) that Accounts pays";
  if (!f.purpose.trim()) return 'Give the purpose';
  const tour = tourRefusal(type, f.docDate, f.tourFrom || null, f.tourTo || null);
  if (tour) return tour;
  if (!f.lines.length) return 'Add at least one line';
  for (const [i, l] of f.lines.entries()) { const why = claimLineRefusal(type, lineInput(l), f.docDate, i); if (why) return why.message; }
  return null;
}
export const expensePayload = (type: ExpenseClaimType, f: ExpenseForm) => ({
  docDate: f.docDate, payeePartyId: f.payeePartyId, purpose: f.purpose.trim(), tourFrom: f.tourFrom || null, tourTo: f.tourTo || null, ...(type === 'PETROL' ? { vehicleNo: opt(f.vehicleNo) } : {}),
  ...(type === 'TA' ? { tourAdvanceId: f.tourAdvanceId } : {}), remarks: opt(f.remarks),
  lines: f.lines.map((l) => ({
    ...(type === 'TOUR_ADVANCE' ? {} : { lineDate: l.lineDate || null, ledgerId: l.ledgerId }), description: l.description.trim(), ...(type === 'PETROL' ? { km: num(l.km), ratePerKm: num(l.ratePerKm) } : { amount: num(l.amount) }),
    fromPlace: opt(l.fromPlace), toPlace: opt(l.toPlace), mode: opt(l.mode),
  })),
});

/** The claimant submits, edits and withdraws; the reporting head approves and rejects (never the claimant). */
export function expenseActions(u: (PermissionHolder & { userId?: string }) | null, type: ExpenseClaimType, d: Pick<ExpenseClaim, 'status' | 'enteredBy' | 'mine'>): FlowAct[] {
  const perm = EXPENSE_CLAIM_TYPES[type].docType;
  return flowActions(u, perm, d).filter((a) => (a === 'submit' ? d.mine : a === 'cancel' ? d.mine || can(u, `${perm}.approve`) : true));
}
export const expenseEditable = (u: PermissionHolder | null, type: ExpenseClaimType, d: Pick<ExpenseClaim, 'status' | 'mine'>) => d.mine && ['DR', 'RJ'].includes(d.status) && can(u, `${EXPENSE_CLAIM_TYPES[type].docType}.edit`);
