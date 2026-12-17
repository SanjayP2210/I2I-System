import {
  ALL_PERMISSIONS, approvalPlan, defaultRolePermissions, digestMail, headsOf, indiaTime, JOB_CODES, jobDue, jobParamProblems, jobParams, JobUser, listLines, OverdueBill, overdueLevel, receivableMail, receivablePlan, ROLE_KEYS, WaitingDoc,
} from '@erp/shared';
import { ScheduledJobsService } from './jobs.service';

/** Phase 6d scheduled jobs: when a job is due, who is told, what the mail says, and one run. Invented people and amounts. */
const users: JobUser[] = [
  { id: 'rep', fullName: 'Sample Rep', email: 'rep@sample.test', reportsToId: 'head' }, { id: 'head', fullName: 'Sample Head', email: 'head@sample.test', reportsToId: 'top' },
  { id: 'top', fullName: 'Sample Director', email: null, reportsToId: null }, { id: 'acc', fullName: 'Sample Accounts', email: 'acc@sample.test', reportsToId: null },
];
const bill = (id: string, daysOverdue: number, ownerId: string | null = 'rep'): OverdueBill => ({ id, partyId: 'p', partyName: 'Sample Buyer', docNo: `INV-${id}`, dueDate: '2026-11-01', daysOverdue, outstanding: 1000.5, ownerId, branchId: 'b1', branchCode: 'HO' });
const p = { firstAfter: 1, headAfter: 30, topAfter: 60 };

describe('Scheduled jobs (6d)', () => {
  describe('when', () => {
    const at = (iso: string) => new Date(iso);
    it('runs once a day from its hour in India, and catches up later the same day', () => {
      expect(indiaTime(at('2026-12-16T20:00:00Z'))).toEqual({ date: '2026-12-17', hour: 1 });
      const j = { enabled: true, runAtHour: 8, lastRunDate: '2026-12-16' };
      expect(jobDue(j, at('2026-12-17T02:29:00Z'))).toBe(false); // 07:59
      expect(jobDue(j, at('2026-12-17T02:30:00Z'))).toBe(true); // 08:00
      expect(jobDue(j, at('2026-12-17T12:00:00Z'))).toBe(true);
      expect(jobDue({ ...j, lastRunDate: '2026-12-17' }, at('2026-12-17T12:00:00Z'))).toBe(false);
      expect(jobDue({ ...j, enabled: false }, at('2026-12-17T12:00:00Z'))).toBe(false);
    });
    it('limits: defaults, ranges and order', () => {
      expect(jobParams('RECEIVABLE_REMINDERS', { headAfter: 45, topAfter: 9999 })).toEqual({ firstAfter: 1, headAfter: 45, topAfter: 60, repeatDays: 7 });
      expect(jobParamProblems('RECEIVABLE_REMINDERS', { headAfter: 70 }).map((x) => x.field)).toEqual(['params.headAfter']);
      expect(jobParamProblems('RECEIVABLE_REMINDERS', { firstAfter: 1.5 })).toHaveLength(1);
      expect(jobParamProblems('DAILY_DIGEST', { anything: 1 })).toHaveLength(1);
      expect(jobParamProblems('APPROVAL_REMINDERS', { afterDays: 3, headAfter: 3 })).toHaveLength(1);
      expect(jobParamProblems('WARRANTY_EXPIRY', { withinDays: 60 })).toEqual([]);
    });
  });

  describe('overdue receivables and escalation by age', () => {
    it('goes up with the age: the marketing person, the reporting head, the next head', () => {
      expect([0, 1, 29, 30, 59, 60, 400].map((d) => overdueLevel(d, p))).toEqual([null, 0, 0, 1, 1, 2, 2]);
      const plan = receivablePlan([bill('a', 5), bill('b', 31), bill('c', 90), bill('d', 0)], users, {}, p);
      const of = (id: string) => plan.find((x) => x.userId === id);
      expect(of('rep')!.own.map((b) => b.id)).toEqual(['a', 'b', 'c']);
      expect(of('head')!.escalated.map((b) => [b.id, b.from])).toEqual([['b', 'Sample Rep'], ['c', 'Sample Rep']]);
      expect(of('top')!.escalated.map((b) => b.id)).toEqual(['c']);
    });
    it('a bill without a marketing person goes to those who enter receipts in its branch', () => {
      const plan = receivablePlan([bill('x', 40, null), bill('y', 40, 'left')], users, { b1: ['acc'] }, p);
      expect(plan).toEqual([{ userId: 'acc', own: [expect.objectContaining({ id: 'x' }), expect.objectContaining({ id: 'y' })], escalated: [] }]);
    });
    it('a loop in the reporting tree ends', () => {
      const loop = [{ ...users[0], reportsToId: 'head' }, { ...users[1], reportsToId: 'rep' }];
      expect(headsOf('rep', loop, 5).map((u) => u.id)).toEqual(['head']);
    });
    it('the mail names the bills and the total, oldest first, and stays short', () => {
      const [x] = receivablePlan([bill('a', 5), bill('b', 31)], users, {}, p).filter((y) => y.userId === 'rep');
      const m = receivableMail(x, 'Sample Rep', 'Sample Works');
      expect(m.subject).toBe('Overdue receivables: 2 bill(s), Rs 2,001.00');
      expect(m.body.indexOf('INV-b')).toBeLessThan(m.body.indexOf('INV-a'));
      expect(m.body).toContain('Sample Buyer: INV-b, due 01-11-2026, 31 days overdue, Rs 1,000.50');
      expect(listLines(Array.from({ length: 45 }, (_, i) => String(i)))).toHaveLength(41);
    });
  });

  it('approvals: each approver, and what waits too long to their head, once', () => {
    const d = (id: string, ageDays: number): WaitingDoc => ({ id, label: 'Invoices', number: id, party: null, ageDays });
    const plan = approvalPlan({ rep: [d('i1', 0), d('i2', 2), d('i3', 5)], acc: [], head: [d('i3', 5)] }, users, { afterDays: 1, headAfter: 3 });
    expect(plan.find((x) => x.userId === 'rep')!.own.map((x) => x.id)).toEqual(['i2', 'i3']);
    expect(plan.find((x) => x.userId === 'head')).toMatchObject({ own: [{ id: 'i3' }], escalated: [{ id: 'i3', from: 'Sample Rep' }] });
    expect(plan.some((x) => x.userId === 'acc')).toBe(false);
  });

  it('the digest lists only what there is; nothing to tell sends nothing', () => {
    expect(digestMail([{ label: 'Overdue bills', count: 0, amount: 0 }], '2026-12-17', 'Sample', 'Sample Works')).toBeNull();
    const m = digestMail([{ label: 'Waiting for your approval', count: 2 }, { label: 'Overdue bills', count: 1, amount: 10 }, { label: 'Items below minimum stock', count: 0 }], '2026-12-17', 'Sample', 'Sample Works')!;
    expect(m.body).toContain('- Waiting for your approval: 2\n- Overdue bills: 1, Rs 10.00');
    expect(m.body).not.toContain('minimum stock');
  });

  describe('one run', () => {
    const run = { id: 'r1', tenantId: 't1', job: 'DAILY_DIGEST', trigger: 'MANUAL', status: 'QUEUED', requestedBy: 'u1', startedAt: null };
    const mailOf = (key: string) => ({ key, branchId: 'b1', address: `${key}@sample.test`, subject: 'S', body: 'B' });
    const make = (o: { run?: object | null; plan?: () => Promise<object>; recent?: string[]; setting?: object | null }) => {
      const db: Record<string, any> = {
        jobRun: { findUnique: jest.fn().mockResolvedValue(o.run === undefined ? run : o.run), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, jobSetting: { findUnique: jest.fn().mockResolvedValue(o.setting ?? null) },
        message: { findMany: jest.fn().mockResolvedValue((o.recent ?? []).map((jobKey) => ({ jobKey }))), create: jest.fn(async () => ({ id: 'm', maxAttempts: 3 })) }, $transaction: jest.fn((fn: (t: unknown) => unknown): unknown => fn(db)),
      };
      const messages = { provider: jest.fn().mockResolvedValue({ name: 'FAKE', settings: { maxAttempts: 3 } }), dispatch: jest.fn() };
      const queue = { deadLetter: jest.fn().mockResolvedValue(undefined) };
      const plan = jest.fn(o.plan ?? (async () => ({ found: 2, mails: [mailOf('a'), mailOf('b')], noAddress: 1 })));
      return { db, messages, queue, plan, svc: new ScheduledJobsService(db as never, { log: jest.fn() } as never, queue as never, messages as never, { plan } as never) };
    };
    const closed = (db: Record<string, any>) => db.jobRun.updateMany.mock.calls.at(-1)[0].data;

    it('writes its messages and closes the run in one transaction, then hands them over', async () => {
      const x = make({});
      await expect(x.svc.process('r1', 1)).resolves.toBe('DONE');
      expect(x.db.message.create).toHaveBeenCalledTimes(2);
      expect(closed(x.db)).toMatchObject({ status: 'DONE', found: 2, messages: 2, skippedRecent: 0, skippedNoAddress: 1 });
      expect(x.messages.dispatch).toHaveBeenCalledWith([{ id: 'm', maxAttempts: 3 }, { id: 'm', maxAttempts: 3 }]);
    });
    it('leaves out a person told within the repeat days', async () => {
      const x = make({ run: { ...run, job: 'WARRANTY_EXPIRY' }, recent: ['WARRANTY_EXPIRY|a'] });
      await x.svc.process('r1', 1);
      expect(closed(x.db)).toMatchObject({ messages: 1, skippedRecent: 1 });
    });
    it('a finished run is left alone; a scheduled one switched off meanwhile is skipped; a quiet day needs no provider', async () => {
      const done = make({ run: { ...run, status: 'DONE' } });
      await done.svc.process('r1', 2);
      expect(done.plan).not.toHaveBeenCalled();
      const off = make({ run: { ...run, trigger: 'SCHEDULE' }, setting: { enabled: false } });
      await off.svc.process('r1', 1);
      expect(off.db.jobRun.update.mock.calls.at(-1)[0].data).toMatchObject({ status: 'SKIPPED' });
      const quiet = make({ plan: async () => ({ found: 0, mails: [], noAddress: 0 }) });
      await quiet.svc.process('r1', 1);
      expect(quiet.messages.provider).not.toHaveBeenCalled();
      expect(closed(quiet.db)).toMatchObject({ status: 'DONE', messages: 0 });
    });
    it('an error is tried again, then fails for good with a dead letter; the log never holds the stack', async () => {
      const x = make({ plan: async () => { throw new Error('secret database text'); } });
      jest.spyOn((x.svc as unknown as { log: { error: () => void } }).log, 'error').mockImplementation(() => undefined);
      await expect(x.svc.process('r1', 1)).resolves.toBe('RETRY');
      await expect(x.svc.process('r1', 3)).resolves.toBe('DONE');
      expect(closed(x.db)).toMatchObject({ status: 'FAILED', error: expect.not.stringContaining('secret') });
      expect(x.queue.deadLetter).toHaveBeenCalledTimes(1);
    });
  });

  it('only Admin starts with the job keys', () => {
    const keys = ALL_PERMISSIONS.filter((k) => k.startsWith('sys.scheduled_job.'));
    expect(keys).toEqual(['sys.scheduled_job.view', 'sys.scheduled_job.create', 'sys.scheduled_job.edit']);
    expect(ROLE_KEYS.filter((r) => defaultRolePermissions(r).some((k) => keys.includes(k)))).toEqual(['admin']);
    expect(JOB_CODES).toHaveLength(5);
  });
});
