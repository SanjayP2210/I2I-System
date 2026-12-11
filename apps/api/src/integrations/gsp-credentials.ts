import { BadRequestException, Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched } from '../common/versioning';
import { GspCredentials } from './gsp.adapter';
import { open, seal, SecretBoxError } from './secret-box';

/** A blank or missing field keeps the stored value; send `clear` names to remove one. The username is a normal setting (gsp.username). */
export class GspCredentialsDto {
  @IsOptional() @IsString() @MaxLength(200) password?: string;
  @IsOptional() @IsString() @MaxLength(200) clientId?: string;
  @IsOptional() @IsString() @MaxLength(200) clientSecret?: string;
  /** The rowVersion the client loaded (0 when none is stored yet); a mismatch means someone else saved first (409). */
  @IsInt() rowVersion: number;
}

type Secret = Omit<GspCredentials, 'username'>;
const FIELDS = ['password', 'clientId', 'clientSecret'] as const;

/** What the API shows of the credentials: whether each is set, never the value. */
export interface GspCredentialsView { hasPassword: boolean; hasClientId: boolean; hasClientSecret: boolean; updatedAt: Date | null; rowVersion: number }

/**
 * GSP credentials of a company (01 #10: each client enters its own in Settings). Stored only encrypted
 * (int_gsp_credential, key from GSP_CREDENTIALS_KEY); never returned by the API, written to a log or to the audit
 * trail (the audit row names the fields that changed, not their values).
 */
@Injectable()
export class GspCredentialService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async secret(tenantId: string): Promise<{ s: Secret; row: { rowVersion: number; updatedAt: Date } | null }> {
    const row = await this.prisma.gspCredential.findUnique({ where: { tenantId } });
    const empty = { password: '', clientId: '', clientSecret: '' };
    if (!row) return { s: empty, row: null };
    return { s: { ...empty, ...(JSON.parse(open(row.secretEnc)) as Partial<Secret>) }, row };
  }

  async view(tenantId: string): Promise<GspCredentialsView> {
    const row = await this.prisma.gspCredential.findUnique({ where: { tenantId } });
    if (!row) return { hasPassword: false, hasClientId: false, hasClientSecret: false, updatedAt: null, rowVersion: 0 };
    let s: Partial<Secret> = {};
    try { s = JSON.parse(open(row.secretEnc)); } catch { /* key changed: shown as not set, so they are entered again */ }
    return { hasPassword: !!s.password, hasClientId: !!s.clientId, hasClientSecret: !!s.clientSecret, updatedAt: row.updatedAt, rowVersion: row.rowVersion };
  }

  /** The decrypted credentials, for the job that calls the GSP only. */
  async load(tenantId: string, username: string): Promise<GspCredentials> {
    return { username, ...(await this.secret(tenantId)).s };
  }

  async save(u: AuthUser, { rowVersion, ...dto }: GspCredentialsDto): Promise<GspCredentialsView> {
    try {
      const row = await this.prisma.gspCredential.findUnique({ where: { tenantId: u.tenantId } });
      let s: Secret = { password: '', clientId: '', clientSecret: '' };
      // A value sealed with an old key cannot be opened: the new entry replaces it.
      if (row) try { s = { ...s, ...(JSON.parse(open(row.secretEnc)) as Partial<Secret>) }; } catch { /* entered again below */ }
      const changed = FIELDS.filter((f) => dto[f] !== undefined && dto[f]!.trim() !== '' && dto[f] !== s[f]);
      const next: Secret = { ...s };
      for (const f of changed) next[f] = dto[f]!.trim();
      const secretEnc = seal(JSON.stringify(next));
      await this.prisma.$transaction(async (tx) => {
        if (row) {
          const res = await tx.gspCredential.updateMany({ where: { tenantId: u.tenantId, rowVersion }, data: { secretEnc, rowVersion: { increment: 1 }, updatedBy: u.userId } });
          assertVersionMatched(res.count);
        } else {
          await tx.gspCredential.create({ data: { tenantId: u.tenantId, secretEnc, createdBy: u.userId, updatedBy: u.userId } });
        }
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'gsp_credentials', after: { changed } }, tx);
      });
      return this.view(u.tenantId);
    } catch (e) {
      if (e instanceof SecretBoxError) throw new BadRequestException({ code: 'CREDENTIALS_KEY_MISSING', message: e.message });
      throw e;
    }
  }
}

@ApiTags('settings')
@Controller('settings/gsp-credentials')
export class GspCredentialsController {
  constructor(private svc: GspCredentialService) {}
  @Get() @RequirePerm('sys.setting.view') get(@CurrentUser() u: AuthUser) { return this.svc.view(u.tenantId); }
  @Put() @RequirePerm('sys.setting.edit') put(@CurrentUser() u: AuthUser, @Body() d: GspCredentialsDto) { return this.svc.save(u, d); }
}
