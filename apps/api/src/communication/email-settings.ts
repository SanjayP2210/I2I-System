import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { Channel, channelState, gspSettingsOf, gspState, messagingSettingsOf, MessagingSettings, ProviderState } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched } from '../common/versioning';
import { open, seal, SecretBoxError } from '../integrations/secret-box';
import { GspCredentialService } from '../integrations/gsp-credentials';
import { gspAdapterFor, GspError, safeError } from '../integrations/gsp.adapter';
import { messageAdapterFor, MessageError } from './message.adapter';
import { isProductionEnv } from '../common/runtime';

export class EmailCredentialsDto {
  /** The SMTP password; blank keeps the stored one. Never returned. */
  @IsOptional() @IsString() @MaxLength(500) password?: string;
  /** Removes the stored password (a relay that needs none). */
  @IsOptional() @IsBoolean() clear?: boolean;
  /** The rowVersion the client loaded (0 when none is stored yet). */
  @IsInt() rowVersion: number;
}
export interface EmailCredentialsView { hasPassword: boolean; updatedAt: Date | null; rowVersion: number }
export interface TestResult { ok: boolean; message: string }
const isProduction = () => isProductionEnv();

/**
 * The company's SMTP password (6c): stored only encrypted (int_email_credential, the same key as the GSP credentials),
 * never returned, logged or written to the audit trail, which names only that it changed.
 */
@Injectable()
export class EmailCredentialService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async view(tenantId: string): Promise<EmailCredentialsView> {
    const row = await this.prisma.emailCredential.findUnique({ where: { tenantId } });
    if (!row) return { hasPassword: false, updatedAt: null, rowVersion: 0 };
    let hasPassword = false;
    try { hasPassword = !!open(row.secretEnc); } catch { /* the key changed: shown as not set, so it is entered again */ }
    return { hasPassword, updatedAt: row.updatedAt, rowVersion: row.rowVersion };
  }

  /** The decrypted password, for the job that sends and the connection test only. */
  async load(tenantId: string): Promise<string> {
    const row = await this.prisma.emailCredential.findUnique({ where: { tenantId } });
    return row ? open(row.secretEnc) : '';
  }

  async save(u: AuthUser, dto: EmailCredentialsDto): Promise<EmailCredentialsView> {
    const { tenantId } = u;
    const password = dto.clear ? '' : dto.password ?? '';
    if (!dto.clear && !password) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Enter the password', fieldErrors: [{ field: 'password', message: 'Required' }] });
    let secretEnc: string;
    try { secretEnc = seal(password); } catch (e) {
      if (e instanceof SecretBoxError) throw new BadRequestException({ code: 'CREDENTIALS_KEY_MISSING', message: e.message });
      throw e;
    }
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.emailCredential.findUnique({ where: { tenantId }, select: { id: true } });
      if (before) assertVersionMatched((await tx.emailCredential.updateMany({ where: { tenantId, rowVersion: dto.rowVersion }, data: { secretEnc, rowVersion: { increment: 1 }, updatedBy: u.userId } })).count);
      else {
        if (dto.rowVersion !== 0) assertVersionMatched(0);
        await tx.emailCredential.create({ data: { tenantId, secretEnc, createdBy: u.userId, updatedBy: u.userId } });
      }
      await this.audit.log({ tenantId, userId: u.userId, action: 'UPDATE', entity: 'email_credentials', entityId: before?.id, after: { password: dto.clear ? 'removed' : 'changed' } }, tx);
    });
    return this.view(tenantId);
  }
}

/** The state of each outside connection, and the Test connection buttons (6c). Nothing here sends a document. */
@Injectable()
export class ConnectionService {
  constructor(private prisma: PrismaService, private audit: AuditService, private email: EmailCredentialService, private gspCreds: GspCredentialService) {}

  private async settings(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const s = (t.settings ?? {}) as { messaging?: Partial<MessagingSettings>; gsp?: object };
    return { messaging: messagingSettingsOf(s.messaging), gsp: gspSettingsOf(s.gsp) };
  }

  /** NOT_CONFIGURED with what is missing, TEST (a test provider that sends nothing) or READY, for email, SMS and the GSP. */
  async states(u: AuthUser): Promise<Record<'email' | 'sms' | 'gsp', ProviderState>> {
    const [{ messaging, gsp }, mail, creds] = await Promise.all([this.settings(u.tenantId), this.email.view(u.tenantId), this.gspCreds.view(u.tenantId)]);
    const channel = (c: Channel) => channelState(c, messaging, mail.hasPassword, isProduction());
    return { email: channel('EMAIL'), sms: channel('SMS'), gsp: gspState(gsp, creds, isProduction()) };
  }

  private async result(u: AuthUser, entity: string, run: () => Promise<string>, secrets: object = {}): Promise<TestResult> {
    let r: TestResult;
    try { r = { ok: true, message: await run() }; } catch (e) {
      if (!(e instanceof MessageError) && !(e instanceof GspError) && !(e instanceof SecretBoxError)) throw e;
      r = { ok: false, message: safeError(e, secrets) };
    }
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'TEST_CONNECTION', entity, after: { ok: r.ok }, reason: r.ok ? undefined : r.message });
    return r;
  }

  /** Signs in to the mail server with the saved settings. No mail is sent. */
  async testEmail(u: AuthUser): Promise<TestResult> {
    const state = (await this.states(u)).email;
    if (state.state === 'NOT_CONFIGURED') return { ok: false, message: state.message };
    const { messaging } = await this.settings(u.tenantId);
    return this.result(u, 'email_connection', async () => {
      const a = messageAdapterFor(messaging.emailProvider, { settings: messaging, password: await this.email.load(u.tenantId) });
      await a.testConnection();
      return state.state === 'TEST' ? 'The test provider answered. It sends nothing' : `${messaging.smtpHost} accepted the sign-in. No mail was sent`;
    });
  }

  /** Signs in to the GSP with the saved settings and the GSTIN of the working branch (or the first with one). No invoice is sent. */
  async testGsp(u: AuthUser): Promise<TestResult> {
    const state = (await this.states(u)).gsp;
    if (state.state === 'NOT_CONFIGURED') return { ok: false, message: state.message };
    const { gsp } = await this.settings(u.tenantId);
    const branches = await this.prisma.branch.findMany({ where: { tenantId: u.tenantId, id: { in: u.branches.map((b) => b.id) }, gstin: { not: null } }, select: { id: true, gstin: true }, orderBy: { code: 'asc' } });
    const gstin = (branches.find((b) => b.id === u.branch?.id) ?? branches[0])?.gstin;
    if (!gstin) return { ok: false, message: 'No branch has a GSTIN: add it in Branches first' };
    const creds = await this.gspCreds.load(u.tenantId, gsp.username).catch((e: unknown) => { if (e instanceof SecretBoxError) return null; throw e; });
    if (!creds) return { ok: false, message: 'The stored GSP credentials cannot be opened: enter them again' };
    return this.result(u, 'gsp_connection', async () => {
      await gspAdapterFor(gsp.provider, { company: u.tenantId, settings: gsp }).testConnection(creds, gstin);
      return state.state === 'TEST' ? 'The test provider answered. It makes no real IRN' : `The GSP accepted the sign-in for ${gstin}`;
    }, creds);
  }
}

@ApiTags('settings')
@Controller('settings/email-credentials')
export class EmailCredentialsController {
  constructor(private svc: EmailCredentialService) {}
  @Get() @RequirePerm('sys.setting.view') get(@CurrentUser() u: AuthUser) { return this.svc.view(u.tenantId); }
  @Put() @RequirePerm('sys.setting.edit') put(@CurrentUser() u: AuthUser, @Body() d: EmailCredentialsDto) { return this.svc.save(u, d); }
}

@ApiTags('settings')
@Controller('settings/connections')
export class ConnectionsController {
  constructor(private svc: ConnectionService) {}
  /** Whether email, SMS and the GSP are configured, and what is missing. */
  @Get() @RequirePerm('sys.setting.view') states(@CurrentUser() u: AuthUser) { return this.svc.states(u); }
  @Post('email/test') @HttpCode(200) @RequirePerm('sys.setting.edit') email(@CurrentUser() u: AuthUser) { return this.svc.testEmail(u); }
  @Post('gsp/test') @HttpCode(200) @RequirePerm('sys.setting.edit') gsp(@CurrentUser() u: AuthUser) { return this.svc.testGsp(u); }
}
