import { PrismaClient } from '@prisma/client';
import { randomInt } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { DEFAULT_SETTINGS, passwordProblems } from '@erp/shared';
import { provisionStandardData } from '../masters/standard-data';
import { provisionTenantRoles } from '../roles/provision';

/**
 * 6g tenant onboarding: one company, ready to sign in to. Creates the company with its default settings (the number
 * patterns, approval and security settings are the tenant settings defaults), the standard data (India's states, GST
 * rate slabs, regions, industries, units, currencies, location types, rejection reasons), the 12 seeded roles with
 * their permissions, the first financial year, the branches, and an Admin user at every branch. The masters a company
 * fills itself (parties, items, ledgers, godowns) start empty. Everything is one transaction: a failure leaves nothing.
 * The Admin password is generated here and returned once; it is never stored in clear and never written to a file.
 */
export interface OnboardInput {
  code: string;
  name: string;
  /** The year starting on 1 April of this calendar year: 2026 is the year 2026-27, code 2627. */
  fyStartYear: number;
  branches: { code: string; name: string; gstin?: string }[];
  adminUsername?: string;
  adminFullName?: string;
  adminEmail?: string;
}

export interface OnboardResult { tenantId: string; code: string; adminUsername: string; adminPassword: string; financialYear: string; branches: string[] }

const CODE_RE = /^[A-Z0-9]{2,20}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const SYMBOLS = '#$%&*+=?@';

/** A random password that meets the default policy: 20 characters, upper, lower, digit and symbol. */
export function generatePassword(length = 20): string {
  const pick = (set: string) => set[randomInt(set.length)];
  const chars = [pick('ABCDEFGHJKLMNPQRSTUVWXYZ'), pick('abcdefghijkmnopqrstuvwxyz'), pick('23456789'), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(ALPHABET + SYMBOLS));
  for (let i = chars.length - 1; i > 0; i--) { const j = randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

/** What is wrong with the input, in plain words (empty when it is fine). */
export function onboardProblems(i: OnboardInput): string[] {
  const out: string[] = [];
  if (!CODE_RE.test(i.code ?? '')) out.push('code: 2 to 20 capital letters or digits');
  if (!i.name?.trim()) out.push('name is required');
  if (!Number.isInteger(i.fyStartYear) || i.fyStartYear < 2017 || i.fyStartYear > 2100) out.push('fyStartYear: the year the financial year starts in, for example 2026 for 2026-27');
  if (!i.branches?.length) out.push('at least one branch is required');
  const seen = new Set<string>();
  for (const b of i.branches ?? []) {
    if (!/^[A-Z0-9]{1,10}$/.test(b.code ?? '')) out.push(`branch code ${b.code ?? ''}: 1 to 10 capital letters or digits`);
    if (seen.has(b.code)) out.push(`branch code ${b.code} is used twice`);
    seen.add(b.code);
    if (!b.name?.trim()) out.push(`branch ${b.code}: a name is required`);
    if (b.gstin && !GSTIN_RE.test(b.gstin)) out.push(`branch ${b.code}: GSTIN ${b.gstin} is not valid`);
  }
  return out;
}

export const financialYearCode = (startYear: number) => `${String(startYear).slice(-2)}${String(startYear + 1).slice(-2)}`;

export async function onboardTenant(prisma: PrismaClient, input: OnboardInput): Promise<OnboardResult> {
  const problems = onboardProblems(input);
  if (problems.length) throw new Error(`Not onboarded: ${problems.join('; ')}`);
  if (await prisma.tenant.findUnique({ where: { code: input.code }, select: { id: true } })) throw new Error(`Not onboarded: a company with code ${input.code} exists already`);
  const username = (input.adminUsername ?? 'admin').trim();
  const password = generatePassword();
  if (passwordProblems(password, username, { minLength: DEFAULT_SETTINGS.passwordMinLength }).length) throw new Error('The generated password does not meet the policy: run again');
  const passwordHash = await bcrypt.hash(password, 10);
  const fyCode = financialYearCode(input.fyStartYear);

  const tenantId = await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({ data: { code: input.code, name: input.name.trim(), settings: DEFAULT_SETTINGS as object } });
    const t = tenant.id;
    await provisionStandardData(tx, t);
    const roles = await provisionTenantRoles(tx, t);
    await tx.financialYear.create({ data: { tenantId: t, code: fyCode, startDate: new Date(Date.UTC(input.fyStartYear, 3, 1)), endDate: new Date(Date.UTC(input.fyStartYear + 1, 2, 31)), isCurrent: true } });
    const branches = [];
    for (const b of input.branches) {
      const state = b.gstin ? await tx.state.findFirst({ where: { tenantId: t, gstStateCode: b.gstin.slice(0, 2) }, select: { id: true } }) : null;
      branches.push(await tx.branch.create({ data: { tenantId: t, code: b.code, name: b.name.trim(), gstin: b.gstin, stateCode: b.gstin?.slice(0, 2), ...(state ? { stateId: state.id } : {}) } }));
    }
    const admin = await tx.user.create({
      data: {
        tenantId: t, username, fullName: input.adminFullName?.trim() || 'Administrator', email: input.adminEmail, passwordHash,
        roles: { create: [{ tenantId: t, roleId: roles.admin }] }, branches: { create: branches.map((b) => ({ tenantId: t, branchId: b.id })) },
      },
    });
    await tx.auditLog.create({
      data: { tenantId: t, userId: admin.id, createdBy: admin.id, updatedBy: admin.id, action: 'ONBOARD', entity: 'tenant', entityId: t, after: { code: input.code, financialYear: fyCode, branches: input.branches.map((b) => b.code) } },
    });
    return t;
  }, { timeout: 120_000, maxWait: 20_000 });

  return { tenantId, code: input.code, adminUsername: username, adminPassword: password, financialYear: fyCode, branches: input.branches.map((b) => b.code) };
}
