import { BadRequestException, Body, Controller, Get, Global, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, Min, ValidateIf } from 'class-validator';
import { Prisma } from '@prisma/client';
import { APPROVAL_DOC_TYPES, isApprovalDocType } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { ApprovalService } from './approval.service';

class RuleListQuery extends ListQuery { @IsOptional() @IsString() docType?: string; }
class ChainQuery {
  @IsString() docType: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) amount: number;
}

class RuleDto {
  /** A catalog resource with an Approve action, e.g. sal.quotation. */
  @IsString() docType: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(20) step: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) minAmount: number;
  /** null: no upper bound. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) maxAmount?: number | null;
  @IsUUID() roleId: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class UpdateRuleDto extends RuleDto { @IsInt() rowVersion: number; }

const fail = (code: string, message: string, field?: string) =>
  new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });
const INCLUDE = { role: { select: { id: true, name: true } } } as const;
const label = (docType: string) => APPROVAL_DOC_TYPES.find((d) => d.key === docType)?.label ?? docType;
const withLabel = <T extends { docType: string }>(r: T) => ({ ...r, docTypeLabel: label(r.docType) });

/** Approval Rules page (07 /admin/approvals): steps and amount bands of each document type's approval. */
@Injectable()
export class ApprovalRulesService {
  constructor(private prisma: PrismaService, private audit: AuditService, private approvals: ApprovalService) {}

  async list(u: AuthUser, q: RuleListQuery) {
    const p = paging(q);
    const text = q.q?.trim().toLowerCase();
    const types = text ? APPROVAL_DOC_TYPES.filter((d) => d.key.includes(text) || d.label.toLowerCase().includes(text)).map((d) => d.key) : undefined;
    const where: Prisma.ApprovalRuleWhereInput = {
      tenantId: u.tenantId,
      ...(q.docType ? { docType: q.docType } : {}),
      ...(types ? { OR: [{ docType: { in: types } }, { role: { name: { contains: text, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.approvalRule.findMany({ where, include: INCLUDE, orderBy: [{ docType: 'asc' }, { step: 'asc' }, { minAmount: 'asc' }], take: p.take, skip: p.skip }),
      this.prisma.approvalRule.count({ where }),
    ]);
    return listPage(items.map(withLabel), total, p);
  }

  async get(u: AuthUser, id: string) {
    const row = await this.prisma.approvalRule.findFirst({ where: { id, tenantId: u.tenantId }, include: INCLUDE });
    if (!row) throw new NotFoundException();
    return withLabel(row);
  }

  /** The chain a document of this type and amount would follow, for the page's "who approves?" check. */
  async chain(u: AuthUser, q: ChainQuery) {
    if (!isApprovalDocType(q.docType)) throw fail('DOC_TYPE_UNKNOWN', `${q.docType} has no approval`, 'docType');
    const steps = await this.approvals.chain(u.tenantId, q.docType, q.amount);
    return { docType: q.docType, docTypeLabel: label(q.docType), amount: new Prisma.Decimal(q.amount).toFixed(2), steps };
  }

  /**
   * The rules a rule must keep: a known document type; a band with min <= max; a role of the company that holds
   * the document's approve permission; and no other active rule of the same type and step whose band overlaps.
   */
  private async check(tx: Prisma.TransactionClient, u: AuthUser, dto: RuleDto, id?: string) {
    if (!isApprovalDocType(dto.docType)) throw fail('DOC_TYPE_UNKNOWN', `${dto.docType} is not a document with an approval`, 'docType');
    const min = new Prisma.Decimal(dto.minAmount);
    const max = dto.maxAmount == null ? null : new Prisma.Decimal(dto.maxAmount);
    if (max && max.lt(min)) throw fail('BAND_INVALID', 'The upper amount must not be below the lower amount', 'maxAmount');
    const role = await tx.role.findFirst({ where: { id: dto.roleId, tenantId: u.tenantId }, select: { name: true, isActive: true } });
    if (!role) throw new NotFoundException('Role not found');
    if (!role.isActive) throw fail('ROLE_INACTIVE', `The ${role.name} role is inactive`, 'roleId');
    const permission = `${dto.docType}.approve`;
    const grants = await tx.rolePermission.count({ where: { tenantId: u.tenantId, roleId: dto.roleId, permission } });
    if (!grants) throw fail('ROLE_CANNOT_APPROVE', `The ${role.name} role cannot approve ${label(dto.docType)}: give it ${permission} in Role Master first`, 'roleId');
    if (dto.isActive === false) return;
    const overlap = await tx.approvalRule.findFirst({
      where: {
        tenantId: u.tenantId, docType: dto.docType, step: dto.step, isActive: true, ...(id ? { id: { not: id } } : {}),
        ...(max ? { minAmount: { lte: max } } : {}),
        OR: [{ maxAmount: null }, { maxAmount: { gte: min } }],
      },
      select: { minAmount: true, maxAmount: true },
    });
    if (overlap) {
      const band = `${overlap.minAmount.toFixed(2)} to ${overlap.maxAmount ? overlap.maxAmount.toFixed(2) : 'any amount'}`;
      throw fail('BAND_OVERLAP', `Step ${dto.step} of ${label(dto.docType)} already has a rule for ${band}: amount bands of one step must not overlap`, 'minAmount');
    }
  }

  private data(dto: RuleDto) {
    return { docType: dto.docType, step: dto.step, minAmount: new Prisma.Decimal(dto.minAmount), maxAmount: dto.maxAmount == null ? null : new Prisma.Decimal(dto.maxAmount), roleId: dto.roleId, isActive: dto.isActive ?? true };
  }

  create(u: AuthUser, dto: RuleDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, u, dto);
      const data = this.data(dto);
      const row = await tx.approvalRule.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: INCLUDE });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'approval_rule', entityId: row.id, after: data }, tx);
      return withLabel(row);
    });
  }

  update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateRuleDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.approvalRule.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      await this.check(tx, u, dto, id);
      const data = this.data(dto);
      const res = await tx.approvalRule.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'approval_rule', entityId: id, before, after: data }, tx);
      return withLabel(await tx.approvalRule.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, include: INCLUDE }));
    });
  }
}

@ApiTags('workflow')
@Controller('workflow/approval-rules')
export class ApprovalRulesController {
  constructor(private svc: ApprovalRulesService) {}
  @Get() @RequirePerm('sys.approval_rule.view') list(@CurrentUser() u: AuthUser, @Query() q: RuleListQuery) { return this.svc.list(u, q); }
  @Get('chain') @RequirePerm('sys.approval_rule.view') chain(@CurrentUser() u: AuthUser, @Query() q: ChainQuery) { return this.svc.chain(u, q); }
  @Get(':id') @RequirePerm('sys.approval_rule.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Post() @RequirePerm('sys.approval_rule.create') create(@CurrentUser() u: AuthUser, @Body() d: RuleDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.approval_rule.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateRuleDto) { return this.svc.update(u, id, d); }
}

/** WorkflowModule (04_MODULES_AND_EVENTS): approval rules and the ApprovalService every document's approve action calls. */
@Global()
@Module({ providers: [ApprovalService, ApprovalRulesService], controllers: [ApprovalRulesController], exports: [ApprovalService] })
export class WorkflowModule {}
