/**
 * Phase 3f-1: Manufacturing Job Card, Issue to production, Issue Return and Production Return, Stock in WIP and job
 * costing. The rules every screen and the API share (03 prd_jobcard, sto_issue, sto_issue_return; 06 Stock effect is
 * data; 12 Stores "Issue Entry", "Manufacturing JobCard"). Stock direction comes from the voucher types (ISP -1,
 * IR and PR +1), never from code.
 */
import { round } from './sales';
import { issueCost, StockMove, StockType } from './stock';
import type { StockValuation } from './settings';

const r2 = (n: number) => round(n, 2);
const r4 = (n: number) => round(n, 4);

// ---------------------------------------------------------------- documents

/** Manufacturing job card: own number series (JC, per branch) and approval (prd.jobcard). */
export const JOB_CARD_DOC = { docType: 'prd.jobcard', series: 'JC', label: 'Job card' } as const;
/** Issue to production: numbered from its voucher type's series (ISP), posts stock out through it. */
export const ISSUE_DOC = { docType: 'sto.issue', voucher: 'ISP', label: 'Issue to production' } as const;
/** Issue return (IR: unused material back from production) and production return (PR: finished goods or scrap). */
export const ISSUE_RETURN_DOC = { docType: 'sto.issue_return', label: 'Issue return' } as const;
export const RETURN_KINDS = { IR: 'Issue return (unused material)', PR: 'Production return (finished goods or scrap)' } as const;
export type ReturnKind = keyof typeof RETURN_KINDS;
export const RETURN_KIND_CODES = Object.keys(RETURN_KINDS) as ReturnKind[];
/** What a return line brings back: material from an issue (IR), the finished item or scrap (PR). */
export const RETURN_PURPOSES = { MATERIAL: 'Unused material', FINISHED: 'Finished item', SCRAP: 'Scrap' } as const;
export type ReturnPurpose = keyof typeof RETURN_PURPOSES;
export const RETURN_PURPOSE_CODES = Object.keys(RETURN_PURPOSES) as ReturnPurpose[];

/** Job card types (12 Stores "Manufacturing JobCard": in-house job card; a sub-assembly for a parent production order). */
export const JOB_CARD_TYPES = { IN_HOUSE: 'In-house', SUB_ASSEMBLY: 'Sub-assembly' } as const;
export type JobCardType = keyof typeof JOB_CARD_TYPES;
export const JOB_CARD_TYPE_CODES = Object.keys(JOB_CARD_TYPES) as JobCardType[];

// ---------------------------------------------------------------- statuses and actions

/** Issue and return: draft, submitted, posted (AU), rejected, cancelled. */
export const ISSUE_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];
export const ISSUE_STATUS_LABEL: Record<IssueStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Posted', RJ: 'Rejected', CN: 'Cancelled' };
export const ISSUE_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type IssueAction = (typeof ISSUE_ACTIONS)[number];

/** Job card: draft, submitted, authorised (in production), rejected, completed (CL), cancelled. */
export const JOB_CARD_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CL', 'CN'] as const;
export type JobCardStatus = (typeof JOB_CARD_STATUSES)[number];
export const JOB_CARD_STATUS_LABEL: Record<JobCardStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Authorised', RJ: 'Rejected', CL: 'Completed', CN: 'Cancelled' };
export const JOB_CARD_ACTIONS = ['edit', 'process', 'submit', 'approve', 'reject', 'cancel'] as const;
export type JobCardAction = (typeof JOB_CARD_ACTIONS)[number];

/**
 * Why an action is refused on an issue or a return, or null. Drafts and rejected ones are changed and submitted; a
 * submitted one is approved (the last approval posts the stock) or rejected; any but a cancelled one may be cancelled
 * with a reason (a posted one gets reversing rows), unless material already came back against it.
 */
export function issueActionRefusal(status: IssueStatus, action: IssueAction, what = 'Issue', opts: { returned?: boolean; finished?: boolean } = {}): string | null {
  const is = `${what} is ${ISSUE_STATUS_LABEL[status]}`;
  switch (action) {
    case 'edit': case 'submit': return status === 'DR' || status === 'RJ' ? null : `${is}: only a draft or rejected one is changed or submitted`;
    case 'approve': case 'reject': return status === 'SB' ? null : `${is}: only a submitted one is approved or rejected`;
    case 'cancel':
      if (status === 'CN') return `${is} already`;
      if (status === 'AU' && opts.returned) return `${is}: material came back against it; cancel those returns first`;
      if (status === 'AU' && opts.finished) return `${is}: the finished item is on the production order's progress; correct it with a stock journal`;
      return null;
  }
}

/**
 * Why a job card action is refused, or null. Draft or rejected: changed and submitted. Process lines (times and cost)
 * are also recorded while it is authorised. Submitted: approved or rejected. Cancel needs a reason and is refused once
 * material was issued to it or anything was produced.
 */
export function jobCardActionRefusal(status: JobCardStatus, action: JobCardAction, opts: { issued?: boolean; produced?: boolean } = {}): string | null {
  const is = `Job card is ${JOB_CARD_STATUS_LABEL[status]}`;
  switch (action) {
    case 'edit': case 'submit': return status === 'DR' || status === 'RJ' ? null : `${is}: only a draft or rejected job card is changed or submitted`;
    case 'process': return ['DR', 'RJ', 'AU'].includes(status) ? null : `${is}: process times are recorded on a draft or an authorised job card`;
    case 'approve': case 'reject': return status === 'SB' ? null : `${is}: only a submitted job card is approved or rejected`;
    case 'cancel':
      if (status === 'CN' || status === 'CL') return `${is}: it can no longer be cancelled`;
      if (opts.produced) return `${is}: items were produced on it`;
      if (opts.issued) return `${is}: material was issued to it; cancel or return the issues first`;
      return null;
  }
}

// ---------------------------------------------------------------- quantities

/** Only fresh stock outside a rejected-stock location is issued: QC hold and rejected stock never go to production. */
export function issueStockTypeRefusal(stockType: StockType | string): string | null {
  if (stockType === 'FRESH') return null;
  return stockType === 'QC_HOLD' ? 'Stock on QC hold cannot be issued: it waits for quality control' : stockType === 'REJECTED' ? 'Rejected stock is never issued to production' : `Stock type ${stockType} cannot be issued`;
}

/**
 * Why an issue line's quantity is refused, or null: not negative, not above what was asked (when a requisition or a
 * job card asked), and not above the usable stock in the godown unless the company allows negative stock.
 */
export function issueQtyRefusal(l: { qty: number; requestedQty?: number | null; usable: number; allowNegative: boolean }): string | null {
  if (!(l.qty >= 0)) return 'The quantity cannot be negative';
  if (l.requestedQty != null && l.requestedQty > 0 && l.qty > r4(l.requestedQty)) return `Only ${r4(l.requestedQty)} was asked for; ${l.qty} cannot be issued`;
  if (!l.allowNegative && l.qty > Math.max(0, r4(l.usable))) return `Only ${Math.max(0, r4(l.usable))} is in usable stock; ${l.qty} cannot be issued`;
  return null;
}

/** What is still to issue on a requisition or job card line: asked less issued on live issues (never below zero). */
export const pendingIssue = (asked: number, onIssues: number) => Math.max(0, r4(asked - onIssues));

/** What may still come back against an issue line: issued less what live returns already carry. */
export const returnableQty = (issued: number, onReturns: number) => Math.max(0, r4(issued - onReturns));

/** Why a return line is refused, or null: above zero and within what may still come back. */
export function returnQtyRefusal(qty: number, returnable: number): string | null {
  if (!(qty > 0)) return 'The quantity must be more than zero';
  if (qty > r4(returnable)) return `Only ${r4(returnable)} of the issue may still come back; ${qty} cannot be returned`;
  return null;
}

/** Why a production return of the finished item is refused, or null: within what the job card has still to produce. */
export function produceRefusal(qty: number, completedQty: number, jobQty: number): string | null {
  if (!(qty > 0)) return 'The quantity produced must be more than zero';
  const left = r4(jobQty - completedQty);
  if (qty > left) return `Only ${Math.max(0, left)} is still to be produced on this job card; ${qty} cannot be returned`;
  return null;
}

// ---------------------------------------------------------------- WIP

/**
 * Stock in WIP of one item on a job card or production order: issued less returned less consumed. Consumed is what
 * the quantity produced used up by the BOM (required per unit x produced, with scrap), never more than is out on the
 * floor.
 * 3f-2: `scrapped` is material recorded as scrap on posted production returns (a scrap line names the material it came
 * from). Recorded scrap takes the place of the BOM's scrap allowance, so the two are not counted twice: used =
 * per unit x produced + the larger of the allowance and the recorded scrap.
 */
export function wipQty(w: { issued: number; returned: number; perUnit: number; scrapPct?: number; produced: number; scrapped?: number }) {
  const net = Math.max(0, r4(w.issued - w.returned));
  const base = Math.max(0, w.perUnit * w.produced);
  const allowance = base * ((w.scrapPct ?? 0) / 100);
  const used = r4(base + Math.max(allowance, Math.max(0, w.scrapped ?? 0)));
  const consumed = Math.min(net, used);
  return { net, consumed: r4(consumed), wip: r4(net - consumed) };
}

/** Why a scrap line's material quantity is refused, or null: more than zero and within what of the material is still out. */
export function scrapMaterialRefusal(qty: number, out: number): string | null {
  if (!(qty > 0)) return 'The material quantity scrapped must be more than zero';
  if (qty > r4(out)) return `Only ${Math.max(0, r4(out))} of this material is out on the shop floor; ${qty} cannot be scrapped`;
  return null;
}

/**
 * Issue Return All (3f-2, the job card's button): what of each material still in WIP comes back, spread over the
 * posted issue lines of that item (newest issue first, each within what it may still take back). Returns the lines
 * per issue; items with nothing in WIP are left out.
 */
export function returnAllLines(
  wip: Readonly<Record<string, number>>,
  issueLines: readonly { issueId: string; issueLineId: string; itemId: string; left: number }[],
): { issueId: string; lines: { issueLineId: string; itemId: string; qty: number }[] }[] {
  const need: Record<string, number> = { ...wip };
  const byIssue = new Map<string, { issueLineId: string; itemId: string; qty: number }[]>();
  for (const l of issueLines) {
    const want = r4(need[l.itemId] ?? 0);
    if (want <= 0 || l.left <= 0) continue;
    const qty = r4(Math.min(want, l.left));
    need[l.itemId] = r4(want - qty);
    byIssue.set(l.issueId, [...(byIssue.get(l.issueId) ?? []), { issueLineId: l.issueLineId, itemId: l.itemId, qty }]);
  }
  return [...byIssue.entries()].map(([issueId, lines]) => ({ issueId, lines }));
}

// ---------------------------------------------------------------- costing

/**
 * The cost of an issue: the company's valuation method at issue time (FIFO takes the oldest layers first; weighted
 * average the average of what is in stock). The stock ledger posts issues at this cost.
 */
export const materialIssueCost = (method: StockValuation, moves: readonly StockMove[], qty: number) => issueCost(method, moves, qty);

/** Hours between two times (start and end of a process), to two places; 0 when the end is not after the start. */
export function processHours(start: Date | string | null | undefined, end: Date | string | null | undefined): number {
  if (!start || !end) return 0;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return ms > 0 ? r2(ms / 3_600_000) : 0;
}

/** Why a process line is refused, or null: a name, the end after the start, a cost rate not below zero. */
export function processLineRefusal(p: { process?: string | null; startAt?: string | null; endAt?: string | null; costRate?: number | null }): string | null {
  if (!p.process?.trim()) return 'Name the process';
  if (p.startAt && p.endAt && new Date(p.endAt).getTime() <= new Date(p.startAt).getTime()) return 'The end time must be after the start time';
  if ((p.costRate ?? 0) < 0) return 'The cost per hour cannot be negative';
  return null;
}

/** A process line's amount: hours (from the times, or as entered) times the cost per hour. */
export function processAmount(p: { startAt?: Date | string | null; endAt?: Date | string | null; hours?: number | null; costRate?: number | null }) {
  const hours = p.startAt && p.endAt ? processHours(p.startAt, p.endAt) : r2(p.hours ?? 0);
  return { hours, amount: r2(hours * (p.costRate ?? 0)) };
}

/**
 * Job card costing: material (issued less returned, at the cost posted in the stock ledger), process (labour and
 * machine time) and overall, in total and per unit of the job card quantity.
 */
export function jobCardCost(material: readonly { costAmount: number }[], processes: readonly { amount: number }[], qty: number) {
  const materialAmount = r2(material.reduce((s, l) => s + l.costAmount, 0));
  const processAmountTotal = r2(processes.reduce((s, p) => s + p.amount, 0));
  const totalAmount = r2(materialAmount + processAmountTotal);
  const per = (v: number) => (qty > 0 ? r4(v / qty) : 0);
  return { materialAmount, processAmount: processAmountTotal, totalAmount, materialPerUnit: per(materialAmount), processPerUnit: per(processAmountTotal), costPerUnit: per(totalAmount) };
}

/** Material cost of a job card line from its stock rows: issues out at their cost, returns back at theirs. */
export function netMaterialCost(rows: readonly { qtyIn: number; qtyOut: number; value: number }[]) {
  let qty = 0;
  let value = 0;
  for (const r of rows) {
    if (r.qtyOut > 0) { qty += r.qtyOut; value += r.value; }
    if (r.qtyIn > 0) { qty -= r.qtyIn; value -= r.value; }
  }
  qty = r4(qty);
  value = r2(value);
  return { qty, value, rate: qty > 0 ? r4(value / qty) : 0 };
}
