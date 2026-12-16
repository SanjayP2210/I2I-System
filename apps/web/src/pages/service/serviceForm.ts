import {
  ServiceNature, serviceCharges, serviceChargesRefusal, ServiceRequestAction, serviceRequestActionRefusal, ServiceRequestStatus, ServiceType, visitRefusal, VisitStatus,
  WarrantyStatus,
} from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

/** One visit of the Services grid as the form holds it. */
export interface VisitForm { fromDate: string; toDate: string; remarks: string; status: VisitStatus }
export interface ServiceRequestForm {
  docDate: string; partyId: string | null; serialId: string | null; serialNo: string; itemId: string | null; invoiceId: string | null;
  serviceType: ServiceType; serviceNature: ServiceNature; complaint: string; complaintBy: string; complaintMobile: string;
  serviceById: string | null; requestById: string | null; perDayCharges: string; lumpSum: string; travelCharges: string; boardingCharges: string;
  remarks: string; visits: VisitForm[]; teamIds: string[];
}
type Ref = { id: string; code: string; name: string };
export interface ServiceRequest {
  id: string; rowVersion: number; docNo: string; docDate: string; partyId: string; itemId: string; serialId: string | null; invoiceId: string | null;
  warrantyStatus: WarrantyStatus; warrantyEnd: string | null; serviceType: ServiceType; serviceNature: ServiceNature; complaint: string; complaintBy: string | null;
  complaintMobile: string | null; serviceById: string; serviceByName: string | null; requestById: string; requestByName: string | null;
  perDayCharges: string; lumpSum: string; travelCharges: string; boardingCharges: string; estimatedCharges: string; actualCharges: number;
  remarks: string | null; closingRemarks: string | null; closedOn: string | null; closedByName: string | null; status: ServiceRequestStatus; reason: string | null;
  enteredBy: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null; waitingFor: string | null;
  branch: { code: string; name: string }; party: Ref & { phone?: string | null }; item: Ref; serial: { id: string; serialNo: string; warrantyStart: string | null; warrantyEnd: string | null } | null;
  invoice: { id: string; docNo: string; docDate: string } | null;
  /** 5c: the order that bills a chargeable request. */
  order: { id: string; docNo: string; status: string } | null;
  visits: { seq: number; fromDate: string; toDate: string; remarks: string | null; status: VisitStatus }[];
  team: { userId: string; fullName: string | null }[];
}
/** A machine found by its serial number (GET /service/requests/serial-lookup). */
export interface SerialMatch {
  id: string; serialNo: string; item: Ref; party: Ref; invoice: { id: string; docNo: string; docDate: string } | null; warrantyStart: string | null; warrantyEnd: string | null;
  warranty: WarrantyStatus; warrantyLabel: string; history: { id: string; docNo: string; docDate: string; status: ServiceRequestStatus; complaint: string }[];
}

export const emptyVisit = (from: string): VisitForm => ({ fromDate: from, toDate: from, remarks: '', status: 'ASSIGNED' });
export const emptyServiceRequest = (today: string): ServiceRequestForm => ({
  docDate: today, partyId: null, serialId: null, serialNo: '', itemId: null, invoiceId: null, serviceType: 'CHARGEABLE', serviceNature: 'BREAKDOWN', complaint: '',
  complaintBy: '', complaintMobile: '', serviceById: null, requestById: null, perDayCharges: '', lumpSum: '', travelCharges: '', boardingCharges: '', remarks: '', visits: [], teamIds: [],
});

const str = (v: string | null | undefined) => (v && Number(v) ? String(Number(v)) : '');
const ymd = (d: string) => d.slice(0, 10);

export const toServiceForm = (d: ServiceRequest): ServiceRequestForm => ({
  docDate: ymd(d.docDate), partyId: d.partyId, serialId: d.serialId, serialNo: d.serial?.serialNo ?? '', itemId: d.itemId, invoiceId: d.invoiceId,
  serviceType: d.serviceType, serviceNature: d.serviceNature, complaint: d.complaint, complaintBy: d.complaintBy ?? '', complaintMobile: d.complaintMobile ?? '',
  serviceById: d.serviceById, requestById: d.requestById, perDayCharges: str(d.perDayCharges), lumpSum: str(d.lumpSum), travelCharges: str(d.travelCharges),
  boardingCharges: str(d.boardingCharges), remarks: d.remarks ?? '', teamIds: d.team.map((t) => t.userId),
  visits: d.visits.map((v) => ({ fromDate: ymd(v.fromDate), toDate: ymd(v.toDate), remarks: v.remarks ?? '', status: v.status })),
});

/** The form's charges as numbers. */
const charges = (f: Pick<ServiceRequestForm, 'perDayCharges' | 'lumpSum' | 'travelCharges' | 'boardingCharges'>) => ({
  perDayCharges: Number(f.perDayCharges || 0), lumpSum: Number(f.lumpSum || 0), travelCharges: Number(f.travelCharges || 0), boardingCharges: Number(f.boardingCharges || 0),
});

/** The estimated charges shown on the form: the same sum the API judges the approval on. */
export const formCharges = (f: ServiceRequestForm) => serviceCharges(charges(f), f.visits);

/** The first thing wrong with the visits, or null. */
export function visitsError(visits: readonly VisitForm[], requestDate: string): string | null {
  for (const [i, v] of visits.entries()) {
    const why = visitRefusal(v, requestDate);
    if (why) return `Visit ${i + 1}: ${why}`;
  }
  return null;
}

/** The first thing wrong with the form, or null (the API checks the same rules). */
export function serviceFormError(f: ServiceRequestForm): string | null {
  if (!f.partyId) return 'Choose the customer';
  if (!f.serialId && !f.itemId) return 'Choose the product, or find the machine by its serial number';
  if (!f.complaint.trim()) return 'Describe the complaint';
  if (!f.serviceById) return 'Choose the engineer (Service by)';
  const c = serviceChargesRefusal(f.serviceType, charges(f));
  if (c) return c;
  return visitsError(f.visits, f.docDate);
}

/** The request body: a serial brings its product and invoice, so they are not sent with it; empty optional fields are left out. */
export function servicePayload(f: ServiceRequestForm) {
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  const visit = (v: VisitForm) => ({ fromDate: v.fromDate, toDate: v.toDate, remarks: opt(v.remarks), status: v.status });
  return {
    docDate: f.docDate, partyId: f.partyId, serialId: f.serialId, itemId: f.serialId ? null : f.itemId, invoiceId: f.serialId ? null : f.invoiceId,
    serviceType: f.serviceType, serviceNature: f.serviceNature, complaint: f.complaint.trim(), complaintBy: opt(f.complaintBy), complaintMobile: opt(f.complaintMobile),
    serviceById: f.serviceById, ...(f.requestById ? { requestById: f.requestById } : {}),
    ...(f.serviceType === 'NON_CHARGEABLE' ? {} : charges(f)), remarks: opt(f.remarks), visits: f.visits.map(visit), teamIds: f.teamIds,
  };
}

export type ServiceAct = Extract<ServiceRequestAction, 'submit' | 'approve' | 'reject' | 'cancel'>;
export const SERVICE_ACT_LABEL: Record<ServiceAct, string> = { submit: 'Submit', approve: 'Approve and assign', reject: 'Reject', cancel: 'Cancel' };

/** Actions the user may take now: the status allows it, the user holds the key, and the approver is not the entry user. */
export function serviceActions(u: (PermissionHolder & { userId?: string }) | null, d: Pick<ServiceRequest, 'status' | 'enteredBy'>): ServiceAct[] {
  const out: ServiceAct[] = [];
  const mine = !!u?.userId && u.userId === d.enteredBy;
  if (can(u, 'ser.service_request.edit') && !serviceRequestActionRefusal(d.status, 'submit')) out.push('submit');
  if (can(u, 'ser.service_request.approve') && !mine && !serviceRequestActionRefusal(d.status, 'approve')) out.push('approve', 'reject');
  if (can(u, 'ser.service_request.cancel') && !serviceRequestActionRefusal(d.status, 'cancel')) out.push('cancel');
  return out;
}

/** While assigned, the engineer records visits and closes the request (edit right). */
export const canWorkVisits = (u: PermissionHolder | null, d: Pick<ServiceRequest, 'status'>) => can(u, 'ser.service_request.edit') && !serviceRequestActionRefusal(d.status, 'visits');
