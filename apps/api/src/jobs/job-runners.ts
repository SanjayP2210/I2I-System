import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import {
  approvalMail, approvalPlan, digestMail, ExpiringMachine, isApprovalDocType, JobCode, JobUser, LowStock, Mail, normalEmail, OverdueBill, receivableMail, receivablePlan, stockMail, WaitingDoc, warrantyMail,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuthUser, loadAuthUser, WorkContext } from '../common/auth';
import { MyWorkService } from '../sales/my-work';
import { StockReportsService } from '../stores/stock-reports.module';

const DAY = 86_400_000;
const num = (v: unknown) => Number(v ?? 0);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** One mail a job wants to send. `key` is who it is for: the same person is not reminded again too soon. */
export interface OutMail extends Mail { key: string; branchId: string; address: string }
export interface JobPlan { /** What the job looked at and found to tell. */ found: number; mails: OutMail[]; /** People who should have been told but have no valid email address. */ noAddress: number }

type UserRow = JobUser & { branchIds: string[]; keys: Set<string> };
interface World { tenantId: string; company: string; today: string; users: UserRow[]; branches: { id: string; code: string; name: string }[] }

/**
 * What each scheduled job finds and who is told (6d). Reads only: the caller writes the messages and the run log in one
 * transaction. Everything is of one company; a mail holds only what its reader may see: their own parties and those
 * escalated to them, their branches, and figures behind a permission they hold.
 */
@Injectable()
export class JobRunners {
  constructor(private prisma: PrismaService, private modules: ModuleRef) {}

  plan(code: JobCode, tenantId: string, p: Record<string, number>, now: Date): Promise<JobPlan> {
    const run: Record<JobCode, (w: World) => Promise<JobPlan>> = {
      RECEIVABLE_REMINDERS: (w) => this.receivables(w, p as never), APPROVAL_REMINDERS: (w) => this.approvals(w, p as never), MIN_STOCK_ALERTS: (w) => this.minStock(w),
      WARRANTY_EXPIRY: (w) => this.warranty(w, p.withinDays), DAILY_DIGEST: (w) => this.digest(w),
    };
    return this.world(tenantId, now).then(run[code]);
  }

  private async world(tenantId: string, now: Date): Promise<World> {
    const [tenant, branches, users] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }),
      this.prisma.branch.findMany({ where: { tenantId, isActive: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
      this.prisma.user.findMany({
        where: { tenantId, isActive: true },
        select: {
          id: true, fullName: true, email: true, reportsToId: true, branches: { where: { isActive: true, branch: { isActive: true } }, select: { branchId: true }, orderBy: { branch: { code: 'asc' } } },
          roles: { where: { role: { isActive: true } }, select: { role: { select: { permissions: { select: { permission: true } } } } } },
        },
      }),
    ]);
    return {
      tenantId, company: tenant.name, today: ymd(now), branches,
      users: users.map((u) => ({ id: u.id, fullName: u.fullName, email: u.email, reportsToId: u.reportsToId, branchIds: u.branches.map((b) => b.branchId), keys: new Set(u.roles.flatMap((r) => r.role.permissions.map((x) => x.permission))) })),
    };
  }

  /** Addresses the mails; the message is logged in the user's own first branch (or the branch it is about). */
  private address(w: World, found: number, list: { userId: string; mail: Mail; branchId?: string }[]): JobPlan {
    const out: JobPlan = { found, mails: [], noAddress: 0 };
    for (const x of list) {
      const u = w.users.find((y) => y.id === x.userId);
      const address = normalEmail(u?.email);
      const branchId = x.branchId ?? u?.branchIds[0] ?? w.branches[0]?.id;
      if (!u || !address || !branchId) { out.noAddress++; continue; }
      out.mails.push({ ...x.mail, key: `${x.userId}${x.branchId ? `:${x.branchId}` : ''}`, branchId, address });
    }
    return out;
  }
  private name(w: World, id: string) { return w.users.find((u) => u.id === id)?.fullName ?? ''; }

  private async overdue(w: World): Promise<OverdueBill[]> {
    const rows = await this.prisma.openItem.findMany({
      where: { tenantId: w.tenantId, side: 'R', status: 'OPEN', dueDate: { lt: new Date(w.today) } }, orderBy: { dueDate: 'asc' },
      select: { id: true, partyId: true, docNo: true, dueDate: true, amount: true, settledAmount: true, branchId: true, party: { select: { name: true, marketingUserId: true } } },
    });
    return rows.map((r) => ({
      id: r.id, partyId: r.partyId, partyName: r.party.name, docNo: r.docNo, dueDate: ymd(r.dueDate), daysOverdue: Math.round((Date.parse(w.today) - r.dueDate.getTime()) / DAY), outstanding: r2(num(r.amount) - num(r.settledAmount)),
      ownerId: r.party.marketingUserId, branchId: r.branchId, branchCode: w.branches.find((b) => b.id === r.branchId)?.code ?? '',
    }));
  }

  private async receivables(w: World, p: { firstAfter: number; headAfter: number; topAfter: number }): Promise<JobPlan> {
    const bills = await this.overdue(w);
    const fallback = Object.fromEntries(w.branches.map((b) => [b.id, w.users.filter((u) => u.keys.has('acc.receipt.create') && u.branchIds.includes(b.id)).map((u) => u.id)]));
    const plans = receivablePlan(bills, w.users, fallback, p);
    return this.address(w, bills.filter((b) => b.daysOverdue >= p.firstAfter).length, plans.map((x) => ({ userId: x.userId, mail: receivableMail(x, this.name(w, x.userId), w.company) })));
  }

  /** What waits for each user by My work's own rules (their rights, limits, scope and step). */
  private async waiting(w: World, u: UserRow): Promise<WaitingDoc[]> {
    if (![...u.keys].some((k) => k.endsWith('.approve'))) return [];
    const user = await loadAuthUser(this.prisma, u.id, w.tenantId);
    if (!user) return [];
    const { groups } = await this.modules.get(MyWorkService, { strict: false }).list(user);
    return groups.filter((g) => isApprovalDocType(g.type)).flatMap((g) => g.items.map((i) => ({ id: `${g.type}:${i.id}`, label: g.label, number: i.number, party: i.party, ageDays: i.ageDays })));
  }

  private async approvals(w: World, p: { afterDays: number; headAfter: number }): Promise<JobPlan> {
    const waiting: Record<string, WaitingDoc[]> = {};
    for (const u of w.users) waiting[u.id] = await this.waiting(w, u);
    const docs = new Set(Object.values(waiting).flat().filter((d) => d.ageDays >= p.afterDays).map((d) => d.id));
    return this.address(w, docs.size, approvalPlan(waiting, w.users, p).map((x) => ({ userId: x.userId, mail: approvalMail(x, this.name(w, x.userId), w.company) })));
  }

  /** Items below minimum in a branch, read as the Min/Max report does. No rate or value is in the mail. */
  private async low(w: World, branch: { id: string; code: string; name: string }): Promise<LowStock[]> {
    const reader = { tenantId: w.tenantId, userId: '', username: 'scheduled job', permissions: [], isAdmin: false, hiddenFields: ['purchase_rate'], ownPartiesOnly: false, branches: [branch] } as AuthUser;
    const ctx = { tenantId: w.tenantId, branchId: branch.id, branchCode: branch.code, fyCode: '', fyOpen: true } as WorkContext;
    const rows = await this.modules.get(StockReportsService, { strict: false }).minMaxRows(reader, ctx, { status: 'BELOW_MIN' });
    return rows.map((r) => ({ itemCode: r.itemCode, itemName: r.itemName, uom: r.uom, stock: r.stock, minQty: r.minQty, onOrder: r.onOrder, onIndent: r.onIndent }));
  }

  private async minStock(w: World): Promise<JobPlan> {
    const list: { userId: string; mail: Mail; branchId: string }[] = [];
    let found = 0;
    for (const b of w.branches) {
      const rows = await this.low(w, b);
      found += rows.length;
      if (rows.length) for (const u of w.users.filter((x) => x.keys.has('pur.indent.create') && x.branchIds.includes(b.id))) list.push({ userId: u.id, branchId: b.id, mail: stockMail(b.name, rows, u.fullName, w.company) });
    }
    return this.address(w, found, list);
  }

  private async warranty(w: World, days: number): Promise<JobPlan> {
    const from = new Date(w.today);
    const rows = await this.prisma.dispatchSerial.findMany({
      where: { tenantId: w.tenantId, status: 'LIVE', warrantyEnd: { gte: from, lte: new Date(from.getTime() + days * DAY) } },
      select: { serialNo: true, warrantyEnd: true, branchId: true, item: { select: { name: true } }, party: { select: { name: true, marketingUserId: true } } },
    });
    const mine = new Map<string, ExpiringMachine[]>();
    const add = (id: string, m: ExpiringMachine) => { const l = mine.get(id) ?? mine.set(id, []).get(id)!; if (!l.includes(m)) l.push(m); };
    for (const r of rows) {
      const m: ExpiringMachine = { serialNo: r.serialNo, itemName: r.item.name, partyName: r.party.name, warrantyEnd: ymd(r.warrantyEnd!) };
      if (r.party.marketingUserId && w.users.some((u) => u.id === r.party.marketingUserId)) add(r.party.marketingUserId, m);
      for (const u of w.users) if (u.keys.has('ser.service_request.create') && u.branchIds.includes(r.branchId)) add(u.id, m);
    }
    return this.address(w, rows.length, [...mine].map(([userId, list]) => ({ userId, mail: warrantyMail(list, days, this.name(w, userId), w.company) })));
  }

  private async digest(w: World): Promise<JobPlan> {
    const [bills, requests] = await Promise.all([
      this.overdue(w), this.prisma.serviceRequest.groupBy({ by: ['branchId'], where: { tenantId: w.tenantId, status: { in: ['SB', 'AS'] } }, _count: { _all: true } } satisfies Prisma.ServiceRequestGroupByArgs),
    ]);
    const low = new Map<string, number>();
    for (const b of w.branches) low.set(b.id, (await this.low(w, b)).length);
    const list: { userId: string; mail: Mail }[] = [];
    let found = 0;
    for (const u of w.users) {
      const sum = (f: (branchId: string) => number) => u.branchIds.reduce((s, b) => s + f(b), 0);
      const owed = bills.filter((b) => (u.keys.has('acc.open_item.view') ? u.branchIds.includes(b.branchId) : b.ownerId === u.id));
      const approvals = (await this.waiting(w, u)).length;
      const lines = [
        { label: 'Waiting for your approval', count: approvals },
        { label: 'Overdue bills', count: owed.length, amount: r2(owed.reduce((s, b) => s + b.outstanding, 0)) },
        ...(u.keys.has('sto.stock_report.view') ? [{ label: 'Items below minimum stock', count: sum((b) => low.get(b) ?? 0) }] : []),
        ...(u.keys.has('ser.service_request.view') ? [{ label: 'Open service requests', count: sum((b) => requests.find((r) => r.branchId === b)?._count._all ?? 0) }] : []),
      ];
      const mail = digestMail(lines, w.today, u.fullName, w.company);
      if (mail) { found++; list.push({ userId: u.id, mail }); }
    }
    return this.address(w, found, list);
  }
}
