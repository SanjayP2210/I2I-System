/**
 * Sales Activity (Phase 5 slice 5f; 12 Sales 2.1 Inquiry Entry, 2.2 Visit Entry): inquiries and visit reports whose
 * product lines hand off to a quotation or a service request. No approval step (06 Flows, step 1).
 */

export const ACTIVITY_KINDS = {
  INQUIRY: { label: 'Inquiry', docType: 'sal.inquiry', series: 'INQ', path: '/sales/inquiries' },
  VISIT: { label: 'Visit report', docType: 'sal.visit', series: 'VR', path: '/sales/visits' },
} as const;
export type ActivityKind = keyof typeof ACTIVITY_KINDS;

/** How an inquiry came (12 Sales 3 "Ref No": email, mail, verbal; the rest is a neutral first list). */
export const INQUIRY_SOURCES = { EMAIL: 'Email', PHONE: 'Phone', VERBAL: 'Verbal', WEBSITE: 'Website', EXHIBITION: 'Exhibition', VISIT: 'Visit', REFERENCE: 'Reference', OTHER: 'Other' } as const;
export type InquirySource = keyof typeof INQUIRY_SOURCES;
export const INQUIRY_SOURCE_CODES = Object.keys(INQUIRY_SOURCES) as InquirySource[];

/** Visit Type (12 Sales 2.2). */
export const VISIT_TYPES = { SALES: 'Sales', SERVICE: 'Service', TRAVELLING: 'Travelling', CONFERENCE: 'To attend a conference', VENDOR_INSPECTION: 'To a vendor for quality inspection', OTHER: 'Others' } as const;
export type VisitType = keyof typeof VISIT_TYPES;
export const VISIT_TYPE_CODES = Object.keys(VISIT_TYPES) as VisitType[];

export const ACTIVITY_STATUSES = ['OP', 'CL', 'CN'] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];
export const ACTIVITY_STATUS_LABEL: Record<ActivityStatus, string> = { OP: 'Active', CL: 'Closed', CN: 'Cancelled' };

export type ActivityAction = 'edit' | 'close' | 'cancel' | 'handoff';
/** Everything is done while the inquiry or visit is active; a closed or cancelled one is final. */
export const activityActionRefusal = (label: string, status: string, _action: ActivityAction): string | null =>
  status === 'OP' ? null : `${label} is ${ACTIVITY_STATUS_LABEL[status as ActivityStatus] ?? status}: only an active one can be changed`;

export interface ActivityLineState { seq: number; quotationRequired: boolean; quotationId: string | null; serviceRequired: boolean; serviceRequestId: string | null }
/** Lines still waiting for what they ask for. */
export const linesToQuote = <T extends ActivityLineState>(lines: readonly T[]): T[] => lines.filter((l) => l.quotationRequired && !l.quotationId);
export const linesToService = <T extends ActivityLineState>(lines: readonly T[]): T[] => lines.filter((l) => l.serviceRequired && !l.serviceRequestId);

/** Why an activity cannot hand off, or null: an active one of a customer in Party Master, with a line that asks for it. */
export function handoffRefusal(a: { status: string; partyId: string | null; waiting: number; what: 'quotation' | 'service request'; label: string }): string | null {
  const closed = activityActionRefusal(a.label, a.status, 'handoff');
  if (closed) return closed;
  if (!a.partyId) return `${a.label} is of a prospect: add it to Party Master and choose it here before making a ${a.what}`;
  return a.waiting ? null : `No line asks for a ${a.what}, or each already has one`;
}

/** Why closing is refused, or null: closing remarks, and no line still waiting for a quotation or service request. */
export function activityCloseRefusal(a: { closeRemarks?: string | null; lines: readonly ActivityLineState[] }): string | null {
  if (!a.closeRemarks?.trim()) return 'Give the closing remarks';
  const open = linesToQuote(a.lines).length + linesToService(a.lines).length;
  return open ? `${open} hand-off(s) are not made yet: make them, or clear the tick on the line` : null;
}

/** The next action goes with its date, on or after the activity's own. */
export function nextActionRefusal(docDate: string, action?: string | null, on?: string | null): string | null {
  if (!!action?.trim() !== !!on) return 'Give both the next action and its date, or neither';
  return on && on.slice(0, 10) < docDate.slice(0, 10) ? 'The next action cannot be before the date' : null;
}
