import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { AuthUser, WorkContext } from '../common/auth';
import { ApprovalService } from '../workflow/approval.service';
import { fail } from '../stores/gate-pass.service';

/** What the After-sales documents of Phase 5 share: dates, the year check, names of users, who an approval waits for. */
export type Tx = Prisma.TransactionClient;
export type Db = Tx | PrismaService;
export { fail };

export const day = (d: string) => new Date(d.slice(0, 10));
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const today = () => new Date().toISOString().slice(0, 10);
export const num = (v: unknown) => Number(v ?? 0);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The date of a document must be inside the financial year the user works in. Returns it. */
export async function assertInYear(db: Db, tenantId: string, fyCode: string, date: string, field = 'docDate'): Promise<Date> {
  const fy = await db.financialYear.findFirst({ where: { tenantId, code: fyCode } });
  const d = day(date);
  if (fy && (d < fy.startDate || d > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, field);
  return d;
}

/** Today, kept inside the financial year and not before `notBefore`: the date of a document another one makes. */
export async function handOffDate(db: Db, tenantId: string, fyCode: string, notBefore: Date): Promise<string> {
  const fy = await db.financialYear.findFirst({ where: { tenantId, code: fyCode } });
  let d = today();
  if (fy && d > ymd(fy.endDate)) d = ymd(fy.endDate);
  return d < ymd(notBefore) ? ymd(notBefore) : d;
}

/** Full names of the company's users, by id. */
export async function userNames(db: Db, tenantId: string, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter(Boolean))] as string[];
  const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
  return (id: string | null | undefined) => users.find((x) => x.id === id)?.fullName ?? null;
}

/** The role a submitted document waits for (Approval Rules), or null. */
export async function waitingFor(approvals: ApprovalService, db: Db, tenantId: string, docType: string, row: { status: string; approvalStep: number | null }, amount: number) {
  if (row.status !== 'SB') return null;
  return (await approvals.chain(tenantId, docType, amount, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null;
}

/** An active user working in the branch: the people an after-sales document may name. */
export async function assertBranchUser(db: Db, u: AuthUser, ctx: WorkContext, id: string, field: string, what: string) {
  const ok = await db.user.count({ where: { tenantId: u.tenantId, id, isActive: true, branches: { some: { branchId: ctx.branchId } } } });
  if (!ok) throw fail('USER_INVALID', `${what} must be an active user working in this branch`, field);
}

/** Date range filter of a list. */
export const dateRange = (from?: string, to?: string) => (from || to ? { docDate: { ...(from ? { gte: day(from) } : {}), ...(to ? { lte: day(to) } : {}) } } : {});
