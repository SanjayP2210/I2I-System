import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Prisma } from '@prisma/client';
import { withRevision } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuthUser, Context, CurrentUser, WorkContext } from '../common/auth';
import { partyScope, scopeUserIds } from '../common/sales-scope';

/** One record found by global search: what it is, its number, its party, and the page that opens it. */
export interface SearchHit { type: SearchType; typeLabel: string; id: string; number: string; party: string | null; date: Date | null; status: string | null; link: string }

export const SEARCH_TYPES = ['quotation', 'proforma', 'order', 'prod_order', 'challan', 'invoice', 'party', 'item'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

/** The shortest text searched: one character would match nearly every record. */
export const SEARCH_MIN_LENGTH = 2;

export class SearchQuery {
  @IsString() @MaxLength(100) q!: string;
  @IsOptional() @IsIn(SEARCH_TYPES as unknown as string[]) type?: SearchType;
  /** Most records per type (default 5 for the quick jump; the results page asks for more). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

interface Source {
  type: SearchType; label: string;
  /** The view permission a user needs to see this type at all (05). */
  permission: string;
  find: (u: AuthUser, ctx: WorkContext, q: string, scope: string[] | null, take: number) => Promise<Omit<SearchHit, 'type' | 'typeLabel'>[]>;
}

const like = (q: string) => ({ contains: q, mode: 'insensitive' as const });
/** Documents match on their own number, or their party's name or code. */
const docMatch = (q: string) => [{ docNo: like(q) }, { party: { OR: [{ name: like(q) }, { code: like(q) }] } }];

/**
 * Global search (13 "Ctrl+K global search: jump to a page or find a document by number or party"; 07 /search). Base
 * access (05): any signed-in user may call it, and each type is searched only with its view permission. Documents
 * follow the list pages' scope: the branch and financial year of the request (X-Branch, X-FY) and the Sales scope
 * (own parties). Masters (parties, items) are company-wide, as their lists are; parties follow the Sales scope too.
 * Read-only: nothing is written or audited.
 */
@Injectable()
export class SearchService {
  constructor(private prisma: PrismaService) {}

  private sources(): Source[] {
    const base = (u: AuthUser, ctx: WorkContext) => ({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, isActive: true });
    const party = (scope: string[] | null) => (scope ? { party: partyScope(scope) } : {});
    const order = { orderBy: [{ docDate: 'desc' as const }, { createdAt: 'desc' as const }] };
    const withParty = { party: { select: { name: true } } };
    return [
      {
        type: 'quotation', label: 'Quotations', permission: 'sal.quotation.view',
        find: async (u, ctx, q, scope, take) => (await this.prisma.quotation.findMany({ where: { ...base(u, ctx), ...party(scope), OR: docMatch(q) }, include: withParty, ...order, take }))
          .map((r) => ({ id: r.id, number: withRevision(r.docNo, r.revision), party: r.party.name, date: r.docDate, status: r.status, link: `/sales/quotations/${r.id}` })),
      },
      {
        type: 'proforma', label: 'Proforma invoices', permission: 'sal.proforma.view',
        find: async (u, ctx, q, scope, take) => (await this.prisma.proforma.findMany({ where: { ...base(u, ctx), ...party(scope), OR: docMatch(q) }, include: withParty, ...order, take }))
          .map((r) => ({ id: r.id, number: r.docNo, party: r.party.name, date: r.docDate, status: r.status, link: `/sales/proformas/${r.id}` })),
      },
      {
        type: 'order', label: 'Orders', permission: 'ord.order.view',
        find: async (u, ctx, q, scope, take) => (await this.prisma.order.findMany({ where: { ...base(u, ctx), ...party(scope), OR: docMatch(q) }, include: withParty, ...order, take }))
          .map((r) => ({ id: r.id, number: r.docNo, party: r.party.name, date: r.docDate, status: r.draft ? 'DRAFT' : r.status, link: `/orders/${r.id}` })),
      },
      {
        type: 'prod_order', label: 'Production orders', permission: 'prd.order.view',
        find: async (u, ctx, q, scope, take) => {
          // A production order has no party of its own: it matches on its number, its order's number or the order's party.
          const where: Prisma.ProdOrderWhereInput = {
            ...base(u, ctx), ...(scope ? { order: { party: partyScope(scope) } } : {}),
            OR: [{ docNo: like(q) }, { order: { docNo: like(q) } }, { order: { party: { OR: [{ name: like(q) }, { code: like(q) }] } } }],
          };
          const rows = await this.prisma.prodOrder.findMany({ where, include: { order: { select: { party: { select: { name: true } } } } }, ...order, take });
          return rows.map((r) => ({ id: r.id, number: r.docNo, party: r.order.party.name, date: r.docDate, status: r.status, link: `/production/orders/${r.id}` }));
        },
      },
      {
        type: 'challan', label: 'Dispatch challans', permission: 'dis.challan.view',
        find: async (u, ctx, q, scope, take) => (await this.prisma.challan.findMany({ where: { ...base(u, ctx), ...party(scope), OR: docMatch(q) }, include: { ...withParty, order: { select: { docNo: true } } }, ...order, take }))
          .map((r) => ({ id: r.id, number: r.docNo ?? (r.order ? `Draft for ${r.order.docNo}` : 'Draft challan'), party: r.party.name, date: r.docDate, status: r.status, link: `/dispatch/challans/${r.id}` })),
      },
      {
        type: 'invoice', label: 'Invoices', permission: 'dis.invoice.view',
        find: async (u, ctx, q, scope, take) => (await this.prisma.invoice.findMany({ where: { ...base(u, ctx), ...party(scope), OR: docMatch(q) }, include: { ...withParty, order: { select: { docNo: true } } }, ...order, take }))
          .map((r) => ({ id: r.id, number: r.docNo ?? `Draft for ${r.order.docNo}`, party: r.party.name, date: r.docDate, status: r.status, link: `/dispatch/invoices/${r.id}` })),
      },
      {
        type: 'party', label: 'Parties', permission: 'mst.party.view',
        find: async (u, _ctx, q, scope, take) => (await this.prisma.party.findMany({
          where: { tenantId: u.tenantId, ...partyScope(scope), OR: [{ code: like(q) }, { name: like(q) }, { gstin: like(q) }] }, orderBy: { name: 'asc' }, take,
        })).map((r) => ({ id: r.id, number: r.code, party: r.name, date: null, status: r.isActive ? r.approvalStatus : 'INACTIVE', link: `/masters/parties/${r.id}` })),
      },
      {
        type: 'item', label: 'Items', permission: 'mst.item.view',
        find: async (u, _ctx, q, _scope, take) => (await this.prisma.item.findMany({ where: { tenantId: u.tenantId, OR: [{ code: like(q) }, { name: like(q) }] }, orderBy: { code: 'asc' }, take }))
          .map((r) => ({ id: r.id, number: r.code, party: r.name, date: null, status: r.isActive ? r.approvalStatus : 'INACTIVE', link: `/masters/items/${r.id}` })),
      },
    ];
  }

  /** The types this user may search: those whose view permission they hold. */
  allowedTypes(u: AuthUser): SearchType[] {
    return this.sources().filter((s) => u.permissions.includes(s.permission)).map((s) => s.type);
  }

  async search(u: AuthUser, ctx: WorkContext, query: SearchQuery) {
    const q = query.q.trim();
    const take = query.limit ?? 5;
    if (q.length < SEARCH_MIN_LENGTH) return { items: [] as SearchHit[], total: 0, page: 1, pageSize: take };
    const scope = await scopeUserIds(this.prisma, u);
    const sources = this.sources().filter((s) => u.permissions.includes(s.permission) && (!query.type || s.type === query.type));
    const found = await Promise.all(sources.map(async (s) => (await s.find(u, ctx, q, scope, take)).map((h): SearchHit => ({ type: s.type, typeLabel: s.label, ...h }))));
    const items = found.flat();
    return { items, total: items.length, page: 1, pageSize: take };
  }
}

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private svc: SearchService) {}

  /**
   * Base access (05): no permission key. Each type is searched only with its view permission; documents in the
   * request's branch and year and the user's Sales scope. `limit` is per type; `pageSize` echoes it.
   */
  @Get()
  search(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SearchQuery) { return this.svc.search(u, ctx, q); }
}

/** Global search across documents and masters (Phase 2 close-out). */
@Module({ providers: [SearchService], controllers: [SearchController] })
export class SearchModule {}
