/**
 * Status codes (06_FLOWS "Status codes"). Orders keep the legacy codes so old reports can be mapped; other documents
 * use the common set. Stored as text with a check constraint; the values live here.
 */

export const ORDER_STATUSES = {
  B: 'Booked',
  A: 'Authorised',
  H: 'Hold',
  PE: 'Part Execute',
  E: 'Executed',
  F: 'Finish',
  X: 'Cancelled',
  D: 'Deactivated',
  OB: 'Old Booked',
} as const;
export type OrderStatus = keyof typeof ORDER_STATUSES;

/** Every new order starts Booked. */
export const NEW_ORDER_STATUS: OrderStatus = 'B';
/** Imported legacy orders only (a read-only archive state); never reached by a transition. */
export const LEGACY_ORDER_STATUS: OrderStatus = 'OB';

/** Allowed order transitions (06_FLOWS). Any other change is refused by the server and logged. */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  B: ['A', 'H', 'X'],
  A: ['H', 'PE', 'X'],
  H: ['A', 'X'],
  PE: ['E', 'H'],
  E: ['F'],
  F: [],
  X: [],
  D: [],
  OB: [],
};

export const canMoveOrder = (from: OrderStatus, to: OrderStatus): boolean => ORDER_TRANSITIONS[from].includes(to);

/** Statuses of every other document. */
export const DOC_STATUSES = {
  DR: 'Draft',
  SB: 'Submitted',
  CK: 'Checked',
  AU: 'Authorised',
  RJ: 'Rejected',
  CL: 'Closed',
  CN: 'Cancelled',
} as const;
export type DocStatus = keyof typeof DOC_STATUSES;

/** Enumerations stored as text with a check constraint (03_DATABASE). */
export const PARTY_TYPES = ['CUSTOMER', 'VENDOR', 'BOTH'] as const;
export type PartyType = (typeof PARTY_TYPES)[number];
export const LEDGER_GROUPS = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'] as const;
export type LedgerGroup = (typeof LEDGER_GROUPS)[number];
