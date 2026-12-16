/**
 * Staff Expenses (Phase 5 slice 5h; 08 "Staff Expense Module"; legacy Cash Voucher, Petrol Bill Entry, T.A. Bill Entry,
 * Tour Advance): claims of the user who entered them, approved by their reporting head, then paid through Accounts.
 */
import { round } from './sales';

export const EXPENSE_SERIES = 'EXP';
export const EXPENSE_PARTY_DOC = 'exp.claim';

/** The four kinds of claim, each a permission resource (05: exp.cash_voucher, exp.petrol_bill, exp.ta_bill, exp.tour_advance). */
export const EXPENSE_CLAIM_TYPES = {
  CASH_VOUCHER: { label: 'Cash voucher', docType: 'exp.cash_voucher', path: 'cash-vouchers', plural: 'Cash vouchers' },
  PETROL: { label: 'Petrol bill', docType: 'exp.petrol_bill', path: 'petrol-bills', plural: 'Petrol bills' },
  TA: { label: 'T.A. bill', docType: 'exp.ta_bill', path: 'ta-bills', plural: 'T.A. bills' },
  TOUR_ADVANCE: { label: 'Tour advance', docType: 'exp.tour_advance', path: 'tour-advances', plural: 'Tour advances' },
} as const;
export type ExpenseClaimType = keyof typeof EXPENSE_CLAIM_TYPES;
export const EXPENSE_CLAIM_TYPE_CODES = Object.keys(EXPENSE_CLAIM_TYPES) as ExpenseClaimType[];
export const claimTypeOfPath = (path: string): ExpenseClaimType | null => EXPENSE_CLAIM_TYPE_CODES.find((t) => EXPENSE_CLAIM_TYPES[t].path === path) ?? null;

export const EXPENSE_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = { DR: 'Draft', SB: 'With the reporting head', AU: 'Approved', RJ: 'Rejected', CN: 'Cancelled' };

/** How far Accounts has paid an approved claim: nothing, part or all of what the employee is owed. */
export const EXPENSE_PAYMENT_STATES = { UNPAID: 'Not paid', PART: 'Part paid', PAID: 'Paid' } as const;
export type ExpensePaymentState = keyof typeof EXPENSE_PAYMENT_STATES;
export const paymentState = (amount: number, settled: number): ExpensePaymentState => (settled <= 0 ? 'UNPAID' : round(amount - settled, 2) <= 0 ? 'PAID' : 'PART');

export const TRAVEL_MODES = { BUS: 'Bus', TRAIN: 'Train', FLIGHT: 'Flight', TAXI: 'Taxi', OWN_VEHICLE: 'Own vehicle', OTHER: 'Other' } as const;
export type TravelMode = keyof typeof TRAVEL_MODES;
export const TRAVEL_MODE_CODES = Object.keys(TRAVEL_MODES) as TravelMode[];

export interface ClaimLineInput { description?: string | null; lineDate?: string | null; ledgerId?: string | null; amount?: number | null; km?: number | null; ratePerKm?: number | null; mode?: string | null }

/** The money of a line: petrol is kilometres times the rate per kilometre; every other line is the amount typed. */
export function claimLineAmount(type: ExpenseClaimType, l: Pick<ClaimLineInput, 'amount' | 'km' | 'ratePerKm'>): { qty: number; rate: number; amount: number } {
  if (type === 'PETROL') {
    const km = Number(l.km ?? 0), rate = Number(l.ratePerKm ?? 0);
    return { qty: km, rate, amount: round(km * rate, 2) };
  }
  const amount = round(Number(l.amount ?? 0), 2);
  return { qty: 1, rate: amount, amount };
}

/** Why a line is refused, or null: described, dated not after the claim, an expense head (an advance has none), and money. */
export function claimLineRefusal(type: ExpenseClaimType, l: ClaimLineInput, docDate: string, i: number): { code: string; message: string; field: string } | null {
  const at = `Line ${i + 1}`;
  const f = (field: string) => `lines.${i}.${field}`;
  if (!l.description?.trim()) return { code: 'DESCRIPTION_REQUIRED', message: `${at}: describe the expense`, field: f('description') };
  if (type === 'PETROL') {
    if (!(Number(l.km) > 0)) return { code: 'KM_REQUIRED', message: `${at}: give the kilometres`, field: f('km') };
    if (!(Number(l.ratePerKm) > 0)) return { code: 'RATE_REQUIRED', message: `${at}: give the rate per kilometre`, field: f('ratePerKm') };
  } else if (!(Number(l.amount) > 0)) return { code: 'AMOUNT_REQUIRED', message: `${at}: enter the amount`, field: f('amount') };
  if (!claimLineAmount(type, l).amount) return { code: 'AMOUNT_REQUIRED', message: `${at}: the amount rounds to nothing`, field: f('amount') };
  if (type === 'TOUR_ADVANCE') return l.ledgerId ? { code: 'ADVANCE_NO_LEDGER', message: `${at}: an advance is not booked to an expense head`, field: f('ledgerId') } : null;
  if (!l.lineDate) return { code: 'LINE_DATE_REQUIRED', message: `${at}: give the date of the expense`, field: f('lineDate') };
  if (l.lineDate.slice(0, 10) > docDate.slice(0, 10)) return { code: 'LINE_DATE_AFTER_CLAIM', message: `${at}: the expense is dated after the claim`, field: f('lineDate') };
  if (!l.ledgerId) return { code: 'LEDGER_REQUIRED', message: `${at}: choose the expense head it is booked to`, field: f('ledgerId') };
  return null;
}

export const claimTotal = (lines: readonly { amount: number }[]): number => round(lines.reduce((s, l) => s + l.amount, 0), 2);

/** Why the tour of a claim is refused, or null: an advance names the tour dates; a T.A. bill may. */
export function tourRefusal(type: ExpenseClaimType, docDate: string, from?: string | null, to?: string | null): string | null {
  if (type === 'TOUR_ADVANCE' && (!from || !to)) return 'Give the dates of the tour';
  if (!!from !== !!to) return 'Give both dates of the tour, or neither';
  if (from && to && to.slice(0, 10) < from.slice(0, 10)) return 'The tour cannot end before it starts';
  if (type === 'TOUR_ADVANCE' && to && to.slice(0, 10) < docDate.slice(0, 10)) return 'A tour advance is asked for before the tour ends';
  return null;
}

/** Only the claimant's reporting head approves or rejects; a claimant with no head is judged by any approver (never the claimant). */
export function reportingHeadRefusal(claimant: { reportsToId: string | null; name: string }, approverId: string, action: 'approve' | 'reject'): string | null {
  if (!claimant.reportsToId || claimant.reportsToId === approverId) return null;
  return `Only ${claimant.name}'s reporting head ${action}s this claim`;
}

/** The voucher of an approved claim: each expense head debited its lines, the employee's account credited the total. */
export function claimVoucherLines(lines: readonly { ledgerId: string; amount: number }[], partyLedgerId: string): { ledgerId: string; debit: number; credit: number }[] {
  const by = new Map<string, number>();
  for (const l of lines) by.set(l.ledgerId, round((by.get(l.ledgerId) ?? 0) + l.amount, 2));
  const out = [...by].map(([ledgerId, debit]) => ({ ledgerId, debit, credit: 0 }));
  return [...out, { ledgerId: partyLedgerId, debit: 0, credit: claimTotal(lines) }];
}

/** An approved claim is cancelled only while Accounts has paid none of it. */
export const claimCancelRefusal = (status: string, settled: number): string | null =>
  status === 'AU' && settled > 0 ? 'Accounts has paid part of this claim: cancel the payment first' : null;
