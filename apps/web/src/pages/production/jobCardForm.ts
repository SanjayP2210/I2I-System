import { JobCardAction, jobCardActionRefusal, JobCardStatus, JobCardType, processAmount } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

interface Ref { id: string; code: string; name: string }
interface DocRef { id: string; docNo: string }

export interface JobCardMaterial {
  id: string; seq: number; itemId: string; qtyPer: string; scrapPct: string; requiredQty: string; issuedQty: string; returnedQty: string; pendingQty: number; costRate?: string; costAmount?: string;
  origin: 'BOM' | 'ISSUE'; item: Ref; uom: { code: string };
}
export interface JobCardProcess { id: string; seq: number; process: string; startAt: string | null; endAt: string | null; hours: string; costRate: string; amount: string; remarks: string | null }
/** A failed daily inspection made for the job card (3f-2). */
export interface FailedInspection { id: string; docNo: string; docDate: string; shift: string; subject: string; status: string; failedCount: number; remarks: string | null; lines: { parameter: string; specification: string | null; value: string | null }[] }

export interface JobCard {
  inspections?: FailedInspection[];
  id: string; rowVersion: number; docNo: string; docDate: string; status: JobCardStatus; jcType: JobCardType; prodOrderId: string; parentProdOrderId: string | null; orderId: string;
  itemId: string; bomId: string | null; machineId: string | null; godownId: string | null; qty: string; completedQty: string; pendingQty: number; remarks: string | null; reason: string | null;
  materialAmount?: string; processAmount: string; totalAmount?: string; estimatedAmount?: string; materialPerUnit?: number; processPerUnit: number; costPerUnit?: number;
  waitingFor?: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null;
  branch: { code: string; name: string }; godown: Ref | null; prodOrder: DocRef & { qty: string; completedQty: string; status: string }; parentProdOrder: DocRef | null;
  order: DocRef & { party: { name: string } }; item: Ref; uom: { code: string }; bom: { id: string; name: string; revision: number } | null; machine: { id: string; model: string; name: string } | null;
  materials: JobCardMaterial[]; processes: JobCardProcess[];
  issues: (DocRef & { status: string })[]; returns: (DocRef & { kind: string; status: string })[]; requisitions: (DocRef & { status: string })[];
}
export type JobCardRow = Omit<JobCard, 'materials' | 'processes' | 'issues' | 'returns' | 'requisitions' | 'branch' | 'godown' | 'parentProdOrder' | 'bom' | 'machine' | 'prodOrder' | 'order'> & {
  prodOrder: DocRef; order: DocRef;
};
export interface EligibleProdOrder { id: string; docNo: string; qty: string; pendingQty: number; order: { docNo: string; party: { name: string } }; item: Ref }

export interface ProcessFormLine { process: string; startAt: string; endAt: string; hours: string; costRate: string; remarks: string }
export interface JobCardForm {
  docDate: string; jcType: JobCardType; prodOrderId: string; parentProdOrderId: string; itemId: string; bomId: string; machineId: string; godownId: string; qty: string; remarks: string;
  processes: ProcessFormLine[];
}
export const emptyProcessLine = (): ProcessFormLine => ({ process: '', startAt: '', endAt: '', hours: '', costRate: '', remarks: '' });
export const emptyJobCardForm = (today = new Date().toISOString().slice(0, 10)): JobCardForm => ({
  docDate: today, jcType: 'IN_HOUSE', prodOrderId: '', parentProdOrderId: '', itemId: '', bomId: '', machineId: '', godownId: '', qty: '', remarks: '', processes: [],
});
/** A datetime-local input value (YYYY-MM-DDTHH:mm) from a stored time. */
const local = (v: string | null) => (v ? v.slice(0, 16) : '');
export const processesFromCard = (d: Pick<JobCard, 'processes'>): ProcessFormLine[] => d.processes.map((p) => ({
  process: p.process, startAt: local(p.startAt), endAt: local(p.endAt), hours: p.startAt && p.endAt ? '' : String(Number(p.hours)), costRate: String(Number(p.costRate)), remarks: p.remarks ?? '',
}));
export const formFromJobCard = (d: JobCard): JobCardForm => ({
  docDate: d.docDate.slice(0, 10), jcType: d.jcType, prodOrderId: d.prodOrderId, parentProdOrderId: d.parentProdOrderId ?? '', itemId: d.itemId, bomId: d.bomId ?? '', machineId: d.machineId ?? '',
  godownId: d.godownId ?? '', qty: String(Number(d.qty)), remarks: d.remarks ?? '', processes: processesFromCard(d),
});

/** The process lines as the API takes them; times are sent as entered (local time of the browser, as ISO). */
export const processesBody = (lines: ProcessFormLine[]) => lines.filter((p) => p.process.trim()).map((p) => ({
  process: p.process.trim(), ...(p.startAt ? { startAt: new Date(p.startAt).toISOString() } : {}), ...(p.endAt ? { endAt: new Date(p.endAt).toISOString() } : {}),
  ...(!p.startAt && p.hours ? { hours: Number(p.hours) } : {}), ...(p.costRate ? { costRate: Number(p.costRate) } : {}), ...(p.remarks.trim() ? { remarks: p.remarks.trim() } : {}),
}));
/** Hours and amount of a process line as the server will work them out. */
export const processPreview = (p: ProcessFormLine) => processAmount({ startAt: p.startAt || null, endAt: p.endAt || null, hours: Number(p.hours) || 0, costRate: Number(p.costRate) || 0 });

export function jobCardBody(f: JobCardForm, rowVersion?: number) {
  const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
  return {
    docDate: f.docDate, jcType: f.jcType, prodOrderId: f.prodOrderId, ...opt('parentProdOrderId', f.parentProdOrderId), ...(f.jcType === 'SUB_ASSEMBLY' ? opt('itemId', f.itemId) : {}),
    ...opt('bomId', f.bomId), ...opt('machineId', f.machineId), ...opt('godownId', f.godownId), qty: Number(f.qty), ...opt('remarks', f.remarks), processes: processesBody(f.processes),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

export function jobCardFormProblem(f: JobCardForm): string | null {
  if (!f.prodOrderId) return 'Choose the production order';
  if (f.jcType === 'SUB_ASSEMBLY' && !f.itemId) return 'Choose the sub-assembly item';
  if (!(Number(f.qty) > 0)) return 'Give the quantity to make';
  if (f.processes.some((p) => p.startAt && p.endAt && p.endAt <= p.startAt)) return 'A process ends before it starts';
  return null;
}

export type JobCardAct = 'submit' | 'approve' | 'reject' | 'cancel';
const PERM: Record<JobCardAct, string> = { submit: 'prd.jobcard.edit', approve: 'prd.jobcard.approve', reject: 'prd.jobcard.approve', cancel: 'prd.jobcard.cancel' };
export const jobCardActions = (user: PermissionHolder | null | undefined, d: Pick<JobCard, 'status' | 'issues' | 'completedQty'>) =>
  (Object.keys(PERM) as JobCardAct[]).filter((a) => !jobCardActionRefusal(d.status, a as JobCardAction, { issued: d.issues.some((i) => i.status !== 'CN'), produced: Number(d.completedQty) > 0 }) && can(user, PERM[a]));
