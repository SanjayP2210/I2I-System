/**
 * Scheduled jobs (Phase 6d): reminders and alerts the system sends on its own, each with a switch, a time and its limits in
 * Settings. Rules of who gets what are pure functions, shared by the API and the web app and unit-tested in
 * apps/api/src/jobs/jobs.spec.ts. Every message leaves through the Communication module.
 */

export interface JobParam { key: string; label: string; hint?: string; default: number; min: number; max: number }
export interface JobDef { code: string; label: string; description: string; params: readonly JobParam[] }

const REPEAT: JobParam = { key: 'repeatDays', label: 'Remind the same person again after (days)', default: 7, min: 1, max: 90 };
export const JOBS = {
  RECEIVABLE_REMINDERS: {
    code: 'RECEIVABLE_REMINDERS', label: 'Overdue receivable reminders', description: 'Lists overdue bills to the party\'s marketing person. Older bills also go to that person\'s reporting head, and the oldest to the next head up.',
    params: [
      { key: 'firstAfter', label: 'Remind when overdue by (days)', default: 1, min: 1, max: 365 },
      { key: 'headAfter', label: 'Also to the reporting head after (days)', default: 30, min: 2, max: 365 },
      { key: 'topAfter', label: 'Also to the next head up after (days)', default: 60, min: 3, max: 730 }, REPEAT,
    ],
  },
  APPROVAL_REMINDERS: {
    code: 'APPROVAL_REMINDERS', label: 'Pending approval reminders', description: 'Tells each approver what waits for them. What waits too long also goes to their reporting head.',
    params: [
      { key: 'afterDays', label: 'Remind when waiting for (days)', default: 1, min: 0, max: 60 },
      { key: 'headAfter', label: 'Also to the reporting head after (days)', default: 3, min: 1, max: 90 }, { ...REPEAT, default: 1 },
    ],
  },
  MIN_STOCK_ALERTS: { code: 'MIN_STOCK_ALERTS', label: 'Minimum stock alerts', description: 'Items below their minimum in a branch, to the people there who raise indents.', params: [{ ...REPEAT, default: 3 }] },
  WARRANTY_EXPIRY: {
    code: 'WARRANTY_EXPIRY', label: 'Warranty expiry reminders', description: 'Machines whose warranty ends soon, to the customer\'s marketing person and the people who raise service requests.',
    params: [{ key: 'withinDays', label: 'Warranty ends within (days)', default: 30, min: 1, max: 365 }, REPEAT],
  },
  DAILY_DIGEST: { code: 'DAILY_DIGEST', label: 'Daily digest', description: 'One mail a day to each person with their approvals waiting, overdue receivables, low stock and open service requests, as far as they may see them.', params: [] },
} as const satisfies Record<string, JobDef>;
export type JobCode = keyof typeof JOBS;
export const JOB_CODES = Object.keys(JOBS) as JobCode[];
export const isJobCode = (v: string): v is JobCode => Object.prototype.hasOwnProperty.call(JOBS, v);

export const JOB_RUN_STATUSES = { QUEUED: 'Queued', RUNNING: 'Running', DONE: 'Done', FAILED: 'Failed', SKIPPED: 'Skipped' } as const;
export type JobRunStatus = keyof typeof JOB_RUN_STATUSES;
export const JOB_TRIGGERS = { SCHEDULE: 'On schedule', MANUAL: 'Run by hand' } as const;
export type JobTrigger = keyof typeof JOB_TRIGGERS;

/** Every job is off until an Admin turns it on, and runs in the morning. */
export const DEFAULT_JOB = { enabled: false, runAtHour: 8 } as const;

/** The job's limits over its defaults; a value outside its range falls back to the default. */
export function jobParams(code: JobCode, saved: unknown): Record<string, number> {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  return Object.fromEntries((JOBS[code].params as readonly JobParam[]).map((p) => { const v = s[p.key]; return [p.key, typeof v === 'number' && Number.isInteger(v) && v >= p.min && v <= p.max ? v : p.default]; }));
}
/** Problems of the limits an Admin typed, by field. */
export function jobParamProblems(code: JobCode, given: Record<string, unknown>): { field: string; message: string }[] {
  const defs = JOBS[code].params as readonly JobParam[];
  const out: { field: string; message: string }[] = Object.keys(given).filter((k) => !defs.some((d) => d.key === k)).map((k) => ({ field: `params.${k}`, message: 'Not a limit of this job' }));
  for (const d of defs) { const v = given[d.key]; if (v !== undefined && !(typeof v === 'number' && Number.isInteger(v) && v >= d.min && v <= d.max)) out.push({ field: `params.${d.key}`, message: `${d.label}: a whole number from ${d.min} to ${d.max}` }); }
  const p = jobParams(code, given);
  if (!out.length && code === 'RECEIVABLE_REMINDERS' && !(p.firstAfter < p.headAfter && p.headAfter < p.topAfter)) out.push({ field: 'params.headAfter', message: 'The days must rise: first reminder, reporting head, next head' });
  if (!out.length && code === 'APPROVAL_REMINDERS' && p.headAfter <= p.afterDays) out.push({ field: 'params.headAfter', message: 'The reporting head comes after the first reminder' });
  return out;
}

// ---------------------------------------------------------------- when

const IST_MINUTES = 330;
/** The date and hour in India, where the companies work, whatever the server's clock zone. */
export function indiaTime(now: Date): { date: string; hour: number } {
  const t = new Date(now.getTime() + IST_MINUTES * 60_000);
  return { date: t.toISOString().slice(0, 10), hour: t.getUTCHours() };
}
/** Whether a job runs now: on, its hour has come, and it has not run on its schedule today. A server that was down at the hour catches up the same day. */
export const jobDue = (j: { enabled: boolean; runAtHour: number; lastRunDate: string | null }, now: Date): boolean => {
  const t = indiaTime(now);
  return j.enabled && t.hour >= j.runAtHour && j.lastRunDate !== t.date;
};

// ---------------------------------------------------------------- who

export interface JobUser { id: string; fullName: string; email: string | null; reportsToId: string | null }

/** The people above a user, nearest first, at most `levels`; a loop in the tree or an inactive head ends it. */
export function headsOf(userId: string, users: readonly JobUser[], levels: number): JobUser[] {
  const by = new Map(users.map((u) => [u.id, u]));
  const out: JobUser[] = [];
  const seen = new Set([userId]);
  let at = by.get(userId)?.reportsToId ?? null;
  while (at && out.length < levels && !seen.has(at)) { seen.add(at); const u = by.get(at); if (!u) break; out.push(u); at = u.reportsToId; }
  return out;
}

export interface OverdueBill { id: string; partyId: string; partyName: string; docNo: string; dueDate: string; daysOverdue: number; outstanding: number; ownerId: string | null; branchId: string; branchCode: string }
export interface Planned<T> { userId: string; own: T[]; escalated: (T & { from: string })[] }

/** How high a bill goes: 0 the marketing person, 1 also the reporting head, 2 also the next head up; null before the first reminder. */
export function overdueLevel(days: number, p: { firstAfter: number; headAfter: number; topAfter: number }): 0 | 1 | 2 | null {
  return days < p.firstAfter ? null : days >= p.topAfter ? 2 : days >= p.headAfter ? 1 : 0;
}

/**
 * Who is told about which overdue bills. A bill with no marketing person goes to the branch's `fallback` people (those who
 * enter receipts). Heads get the bills of everyone below them under "escalated", with whose they are.
 */
export function receivablePlan(bills: readonly OverdueBill[], users: readonly JobUser[], fallback: Readonly<Record<string, readonly string[]>>, p: { firstAfter: number; headAfter: number; topAfter: number }): Planned<OverdueBill>[] {
  const out = new Map<string, Planned<OverdueBill>>();
  const of = (id: string) => out.get(id) ?? out.set(id, { userId: id, own: [], escalated: [] }).get(id)!;
  const active = new Map(users.map((u) => [u.id, u]));
  for (const b of bills) {
    const level = overdueLevel(b.daysOverdue, p);
    if (level === null) continue;
    const owner = b.ownerId && active.get(b.ownerId);
    if (!owner) { for (const id of fallback[b.branchId] ?? []) of(id).own.push(b); continue; }
    of(owner.id).own.push(b);
    for (const h of headsOf(owner.id, users, level)) of(h.id).escalated.push({ ...b, from: owner.fullName });
  }
  return [...out.values()];
}

export interface WaitingDoc { id: string; label: string; number: string; party: string | null; ageDays: number }
/** Approvals waiting, per approver, and to the reporting head those that wait too long. The same document is listed once per head. */
export function approvalPlan(waiting: Readonly<Record<string, readonly WaitingDoc[]>>, users: readonly JobUser[], p: { afterDays: number; headAfter: number }): Planned<WaitingDoc>[] {
  const out = new Map<string, Planned<WaitingDoc>>();
  const of = (id: string) => out.get(id) ?? out.set(id, { userId: id, own: [], escalated: [] }).get(id)!;
  for (const [userId, docs] of Object.entries(waiting)) {
    const due = docs.filter((d) => d.ageDays >= p.afterDays);
    if (due.length) of(userId).own.push(...due);
    const head = headsOf(userId, users, 1)[0];
    const name = users.find((u) => u.id === userId)?.fullName ?? '';
    if (head) for (const d of due.filter((x) => x.ageDays >= p.headAfter)) if (!of(head.id).escalated.some((e) => e.id === d.id)) of(head.id).escalated.push({ ...d, from: name });
  }
  return [...out.values()].filter((x) => x.own.length || x.escalated.length);
}

// ---------------------------------------------------------------- the text of a mail

const MAX_LINES = 40;
const money = (n: number) => `Rs ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dmy = (d: string) => d.slice(0, 10).split('-').reverse().join('-');
/** A list in a mail: at most 40 lines, then how many more the report shows. */
export const listLines = (lines: readonly string[]): string[] => (lines.length <= MAX_LINES ? [...lines] : [...lines.slice(0, MAX_LINES), `... and ${lines.length - MAX_LINES} more in the ERP`]);
export interface Mail { subject: string; body: string }
const mail = (subject: string, name: string, parts: (string | string[])[], company: string): Mail =>
  ({ subject: subject.slice(0, 200), body: [`Dear ${name},`, '', ...parts.flatMap((p) => (Array.isArray(p) ? [...p, ''] : [p, ''])), `Sent by the ERP of ${company}. Please do not reply to this mail.`].join('\n') });

const billLine = (b: OverdueBill & { from?: string }) => `- ${b.partyName}: ${b.docNo}, due ${dmy(b.dueDate)}, ${b.daysOverdue} days overdue, ${money(b.outstanding)}${b.from ? ` (${b.from})` : ''}`;
export function receivableMail(plan: Planned<OverdueBill>, name: string, company: string): Mail {
  const total = (l: readonly OverdueBill[]) => Math.round(l.reduce((s, b) => s + b.outstanding, 0) * 100) / 100;
  const sort = <T extends OverdueBill>(l: readonly T[]) => [...l].sort((a, b) => b.daysOverdue - a.daysOverdue);
  const all = new Map([...plan.own, ...plan.escalated].map((b) => [b.id, b]));
  return mail(`Overdue receivables: ${all.size} bill(s), ${money(total([...all.values()]))}`, name, [
    ...(plan.own.length ? [`${plan.own.length} bill(s) of your customers are overdue, ${money(total(plan.own))} in all:`, listLines(sort(plan.own).map(billLine))] : []),
    ...(plan.escalated.length ? [`Escalated to you as reporting head: ${plan.escalated.length} bill(s), ${money(total(plan.escalated))}:`, listLines(sort(plan.escalated).map(billLine))] : []),
  ], company);
}
const docLine = (d: WaitingDoc & { from?: string }) => `- ${d.label} ${d.number}${d.party ? `, ${d.party}` : ''}, waiting ${d.ageDays} day(s)${d.from ? ` for ${d.from}` : ''}`;
export function approvalMail(plan: Planned<WaitingDoc>, name: string, company: string): Mail {
  const sort = <T extends WaitingDoc>(l: readonly T[]) => [...l].sort((a, b) => b.ageDays - a.ageDays);
  return mail(`Approvals waiting: ${plan.own.length + plan.escalated.length}`, name, [
    ...(plan.own.length ? [`${plan.own.length} document(s) wait for your approval (My work):`, listLines(sort(plan.own).map(docLine))] : []),
    ...(plan.escalated.length ? [`Waiting too long with your team: ${plan.escalated.length} document(s):`, listLines(sort(plan.escalated).map(docLine))] : []),
  ], company);
}
export interface LowStock { itemCode: string; itemName: string; uom: string | null; stock: number; minQty: number; onOrder: number; onIndent: number }
export const stockMail = (branch: string, rows: readonly LowStock[], name: string, company: string): Mail => mail(`Stock below minimum in ${branch}: ${rows.length} item(s)`, name, [
  `${rows.length} item(s) are below their minimum in ${branch}:`,
  listLines(rows.map((r) => `- ${r.itemCode} ${r.itemName}: ${r.stock} ${r.uom ?? ''} in stock, minimum ${r.minQty}, on order ${r.onOrder}, on indent ${r.onIndent}`)),
], company);
export interface ExpiringMachine { serialNo: string; itemName: string; partyName: string; warrantyEnd: string }
export const warrantyMail = (rows: readonly ExpiringMachine[], days: number, name: string, company: string): Mail => mail(`Warranty ending soon: ${rows.length} machine(s)`, name, [
  `The warranty of ${rows.length} machine(s) ends within ${days} days:`, listLines([...rows].sort((a, b) => a.warrantyEnd.localeCompare(b.warrantyEnd)).map((r) => `- ${r.partyName}: ${r.itemName}, serial ${r.serialNo}, up to ${dmy(r.warrantyEnd)}`)),
], company);
/** The digest: a count per line, only those the user may see; null when there is nothing to tell. */
export function digestMail(lines: readonly { label: string; count: number; amount?: number }[], date: string, name: string, company: string): Mail | null {
  const some = lines.filter((l) => l.count > 0);
  return some.length ? mail(`Your day: ${dmy(date)}`, name, ['Today in the ERP:', some.map((l) => `- ${l.label}: ${l.count}${l.amount !== undefined ? `, ${money(l.amount)}` : ''}`)], company) : null;
}
