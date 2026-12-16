import { ActivityKind, ActivityStatus, InquirySource, nextActionRefusal, ServiceNature, ServiceType, VisitType } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

type Ref = { id: string; code: string; name: string };
type DocRef = { id: string; docNo: string; status: string };
export interface ActivityLineForm { id?: string; itemId: string | null; item: Ref | null; qty: string; remarks: string; quotationRequired: boolean; serviceRequired: boolean; quotation: DocRef | null; serviceRequest: DocRef | null }
export interface ActivityForm {
  docDate: string; prospect: boolean; partyId: string | null; prospectName: string; contactPerson: string; contactPhone: string; contactEmail: string; address: string; source: InquirySource; exhibition: string; visitType: VisitType;
  inquiryId: string | null; ownerId: string | null; teamIds: string[]; introRemarks: string; conclusion: string; remarks: string; nextAction: string; nextActionOn: string; lines: ActivityLineForm[];
}
export interface Activity {
  id: string; rowVersion: number; kind: ActivityKind; docNo: string; docDate: string; status: ActivityStatus; reason: string | null; prospectName: string | null; contactPerson: string | null; contactPhone: string | null; contactEmail: string | null;
  address: string | null; source: InquirySource | null; exhibition: string | null; visitType: VisitType | null; introRemarks: string | null; conclusion: string | null; remarks: string | null; nextAction: string | null; nextActionOn: string | null;
  closeRemarks: string | null; closedOn: string | null; enteredByName?: string | null; closedByName?: string | null; party: Ref | null; owner: { id: string; fullName: string }; inquiry: { id: string; docNo: string } | null;
  branch?: { code: string; name: string }; visits?: { id: string; docNo: string; docDate: string; status: string }[]; teamIds: string[]; team?: { userId: string; fullName: string | null }[]; toQuote?: number; toService?: number;
  lines: { id: string; seq: number; item: Ref; uom: { code: string }; qty: string; remarks: string | null; quotationRequired: boolean; quotation: DocRef | null; serviceRequired: boolean; serviceRequest: DocRef | null }[];
}

export const emptyActivity = (today: string, from?: Activity | null): ActivityForm => ({
  docDate: today, prospect: !!from && !from.party, partyId: from?.party?.id ?? null, prospectName: from?.prospectName ?? '', contactPerson: from?.contactPerson ?? '', contactPhone: from?.contactPhone ?? '', contactEmail: from?.contactEmail ?? '', address: from?.address ?? '',
  source: 'EMAIL', exhibition: '', visitType: 'SALES', inquiryId: from?.id ?? null, ownerId: null, teamIds: [], introRemarks: '', conclusion: '', remarks: '', nextAction: '', nextActionOn: '', lines: [],
});
export const emptyActivityLine = (): ActivityLineForm => ({ itemId: null, item: null, qty: '1', remarks: '', quotationRequired: false, serviceRequired: false, quotation: null, serviceRequest: null });
const s = (v: string | null | undefined) => v ?? '';
export const toActivityForm = (d: Activity): ActivityForm => ({
  docDate: d.docDate.slice(0, 10), prospect: !d.party, partyId: d.party?.id ?? null, prospectName: s(d.prospectName), contactPerson: s(d.contactPerson), contactPhone: s(d.contactPhone), contactEmail: s(d.contactEmail), address: s(d.address),
  source: d.source ?? 'OTHER', exhibition: s(d.exhibition), visitType: d.visitType ?? 'OTHER', inquiryId: d.inquiry?.id ?? null, ownerId: d.owner.id, teamIds: d.teamIds, introRemarks: s(d.introRemarks), conclusion: s(d.conclusion), remarks: s(d.remarks),
  nextAction: s(d.nextAction), nextActionOn: s(d.nextActionOn).slice(0, 10),
  lines: d.lines.map((l) => ({ id: l.id, itemId: l.item.id, item: l.item, qty: String(Number(l.qty)), remarks: s(l.remarks), quotationRequired: l.quotationRequired, serviceRequired: l.serviceRequired, quotation: l.quotation, serviceRequest: l.serviceRequest })),
});

export function activityFormError(f: ActivityForm): string | null {
  if (f.prospect ? !f.prospectName.trim() : !f.partyId) return f.prospect ? 'Give the name of the prospect' : 'Choose the customer';
  const bad = f.lines.findIndex((l) => !l.itemId || !(Number(l.qty) > 0));
  if (bad >= 0) return `Product ${bad + 1}: choose the item and a quantity`;
  return nextActionRefusal(f.docDate, f.nextAction, f.nextActionOn || null);
}

const opt = (v: string) => (v.trim() ? v.trim() : undefined);
export const activityPayload = (kind: ActivityKind, f: ActivityForm) => ({
  docDate: f.docDate, ...(f.prospect ? { prospectName: f.prospectName.trim() } : { partyId: f.partyId }), contactPerson: opt(f.contactPerson), contactPhone: opt(f.contactPhone), contactEmail: opt(f.contactEmail), address: opt(f.address),
  ...(kind === 'INQUIRY' ? { source: f.source, exhibition: f.source === 'EXHIBITION' ? opt(f.exhibition) : undefined } : { visitType: f.visitType, inquiryId: f.inquiryId }), ...(f.ownerId ? { ownerId: f.ownerId } : {}), teamIds: f.teamIds,
  introRemarks: opt(f.introRemarks), conclusion: opt(f.conclusion), remarks: opt(f.remarks), nextAction: opt(f.nextAction), nextActionOn: f.nextActionOn || null,
  lines: f.lines.map((l) => ({ ...(l.id ? { id: l.id } : {}), itemId: l.itemId, qty: Number(l.qty), remarks: opt(l.remarks), quotationRequired: l.quotationRequired, serviceRequired: l.serviceRequired })),
});

/** What the user may do on an active inquiry or visit: each hand-off needs the right to make that document. */
export function activityRights(u: PermissionHolder | null, perm: string, d: Pick<Activity, 'status' | 'party' | 'toQuote' | 'toService'>) {
  const open = d.status === 'OP';
  return {
    edit: open && can(u, `${perm}.edit`), cancel: open && can(u, `${perm}.cancel`), close: open && can(u, `${perm}.edit`) && !d.toQuote && !d.toService,
    quote: open && !!d.party && !!d.toQuote && can(u, 'sal.quotation.create'), service: open && !!d.party && !!d.toService && can(u, 'ser.service_request.create'),
  };
}
export interface ServiceHandoff { lineId: string; serviceById: string | null; serviceType: ServiceType; serviceNature: ServiceNature; complaint: string }
