/**
 * After-sales (Phase 5 slice 5a): warranty from the dispatch serial register, and Service Request (08 "Service
 * Request"; 12 Sales 5.2). The rules the API enforces and the web form shows, in one place.
 */

export const SERVICE_REQUEST_DOC = { docType: 'ser.service_request', series: 'SR' } as const;

// ---------------------------------------------------------------- warranty

/** Warranty of a machine on a date: in warranty, out of it, or unknown (no issued invoice, so no start date). */
export const WARRANTY_STATUSES = { IN_WARRANTY: 'In warranty', OUT_OF_WARRANTY: 'Out of warranty', UNKNOWN: 'Not known' } as const;
export type WarrantyStatus = keyof typeof WARRANTY_STATUSES;
export const WARRANTY_STATUS_CODES = Object.keys(WARRANTY_STATUSES) as WarrantyStatus[];

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (d: Date | string) => new Date(`${(typeof d === 'string' ? d : ymd(d)).slice(0, 10)}T00:00:00Z`);

/** The months of warranty of an item: its own, else the company's default (Settings). Never negative. */
export function warrantyMonthsFor(itemMonths: number | null | undefined, defaultMonths: number): number {
  const m = itemMonths ?? defaultMonths;
  return Number.isInteger(m) && m > 0 ? m : 0;
}

/**
 * The last day of warranty: the start plus the months, less one day (12 months from 2026-07-20 end on 2027-07-19).
 * A start on a day the end month lacks runs to that month's last day (2026-01-31 plus 1 month ends 2026-02-27).
 * Zero months: no warranty, so null.
 */
export function warrantyEnd(start: Date | string, months: number): string | null {
  if (!months || months <= 0) return null;
  const s = asDate(start);
  const y = s.getUTCFullYear();
  const m = s.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(y, m, Math.min(s.getUTCDate(), lastDay)));
  end.setUTCDate(end.getUTCDate() - 1);
  return ymd(end);
}

/** Warranty on a date: in warranty up to and including the last day; unknown with no end. */
export function warrantyStatus(end: Date | string | null | undefined, on: Date | string): WarrantyStatus {
  if (!end) return 'UNKNOWN';
  return asDate(on) <= asDate(end) ? 'IN_WARRANTY' : 'OUT_OF_WARRANTY';
}

// ---------------------------------------------------------------- service request

/** Service Type (12 Sales 5.2): chargeable, non-chargeable, online. */
export const SERVICE_TYPES = { CHARGEABLE: 'Chargeable', NON_CHARGEABLE: 'Non-chargeable', ONLINE: 'Online' } as const;
export type ServiceType = keyof typeof SERVICE_TYPES;
export const SERVICE_TYPE_CODES = Object.keys(SERVICE_TYPES) as ServiceType[];

/** Type Of Service (12 Sales 5.2; the legacy options were not captured, so these are a neutral first list). */
export const SERVICE_NATURES = { BREAKDOWN: 'Breakdown', INSTALLATION: 'Installation and commissioning', PREVENTIVE: 'Preventive maintenance', TRAINING: 'Training', OTHER: 'Other' } as const;
export type ServiceNature = keyof typeof SERVICE_NATURES;
export const SERVICE_NATURE_CODES = Object.keys(SERVICE_NATURES) as ServiceNature[];

/** A visit of the Services grid: assigned, then done. */
export const VISIT_STATUSES = { ASSIGNED: 'Assigned', DONE: 'Done' } as const;
export type VisitStatus = keyof typeof VISIT_STATUSES;
export const VISIT_STATUS_CODES = Object.keys(VISIT_STATUSES) as VisitStatus[];

/** Draft, submitted, assigned (authorised: the engineer goes), closed (finished), rejected, cancelled. */
export const SERVICE_REQUEST_STATUSES = ['DR', 'SB', 'AS', 'CL', 'RJ', 'CN'] as const;
export type ServiceRequestStatus = (typeof SERVICE_REQUEST_STATUSES)[number];
export const SERVICE_REQUEST_STATUS_LABEL: Record<ServiceRequestStatus, string> = {
  DR: 'Draft', SB: 'Pending authorisation', AS: 'Assigned', CL: 'Closed', RJ: 'Rejected', CN: 'Cancelled',
};
/** edit: the form; visits: the engineer's visit dates and status while assigned; close: finish with closing remarks. */
export const SERVICE_REQUEST_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel', 'visits', 'close'] as const;
export type ServiceRequestAction = (typeof SERVICE_REQUEST_ACTIONS)[number];

/** Why a service request action is refused in this status, or null. */
export function serviceRequestActionRefusal(status: ServiceRequestStatus, action: ServiceRequestAction): string | null {
  const is = `Service request is ${SERVICE_REQUEST_STATUS_LABEL[status]}`;
  const only = (ok: ServiceRequestStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected request can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected request can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted request can be approved or rejected');
    case 'visits': return only(['AS'], 'visits are recorded while the request is assigned');
    case 'close': return only(['AS'], 'only an assigned request can be closed');
    case 'cancel': return only(['DR', 'SB', 'AS', 'RJ'], 'it can no longer be cancelled');
  }
}

export interface VisitInput { fromDate: string; toDate: string; status?: string | null }
export interface ChargesInput { perDayCharges?: number | null; lumpSum?: number | null; travelCharges?: number | null; boardingCharges?: number | null }

const days = (v: VisitInput) => Math.round((asDate(v.toDate).getTime() - asDate(v.fromDate).getTime()) / 86_400_000) + 1;
const money = (n: number) => Math.round(n * 100) / 100;

/** Why a visit is refused, or null: from and to dates in order, not before the request date. */
export function visitRefusal(v: VisitInput, requestDate: string): string | null {
  if (!v.fromDate || !v.toDate) return 'A visit needs its from and to dates';
  if (asDate(v.toDate) < asDate(v.fromDate)) return 'A visit cannot end before it starts';
  if (asDate(v.fromDate) < asDate(requestDate)) return 'A visit cannot start before the request date';
  if (v.status && !VISIT_STATUS_CODES.includes(v.status as VisitStatus)) return 'A visit is Assigned or Done';
  return null;
}

/** Days on site over all visits, each counted from and to inclusive. */
export const visitDays = (visits: readonly VisitInput[]): number => visits.reduce((s, v) => s + Math.max(days(v), 0), 0);

/**
 * The estimated charges of a request, the amount its approval is judged on: per-day charges times the days on site,
 * plus the lump sum, travel and boarding.
 */
export function serviceCharges(c: ChargesInput, visits: readonly VisitInput[]): number {
  const n = (x: number | null | undefined) => Number(x ?? 0);
  return money(n(c.perDayCharges) * visitDays(visits) + n(c.lumpSum) + n(c.travelCharges) + n(c.boardingCharges));
}

/** Why the charges are refused, or null: none negative; a non-chargeable request carries no charges. */
export function serviceChargesRefusal(type: ServiceType, c: ChargesInput): string | null {
  const all = [c.perDayCharges, c.lumpSum, c.travelCharges, c.boardingCharges].map((x) => Number(x ?? 0));
  if (all.some((x) => !Number.isFinite(x) || x < 0)) return 'Charges cannot be negative';
  if (type === 'NON_CHARGEABLE' && all.some((x) => x > 0)) return 'A non-chargeable request carries no charges';
  return null;
}

/** Why closing is refused, or null: closing remarks, a closing date between the request date and today, every visit done. */
export function serviceCloseRefusal(c: { closingRemarks?: string | null; closedOn: string; requestDate: string; today: string; visits: readonly { status: string }[] }): string | null {
  if (!c.closingRemarks?.trim()) return 'Give the closing remarks';
  if (asDate(c.closedOn) < asDate(c.requestDate)) return 'The closing date cannot be before the request date';
  if (asDate(c.closedOn) > asDate(c.today)) return 'The closing date cannot be in the future';
  const open = c.visits.filter((v) => v.status !== 'DONE').length;
  if (open) return `${open} visit(s) are not done yet`;
  return null;
}
