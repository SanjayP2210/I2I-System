import { INestApplication } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { DEFAULT_SETTINGS, RoleKey } from '@erp/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma.service';
import { provisionTenantRoles } from '../src/roles/provision';

const uniq = () => randomBytes(4).toString('hex').toUpperCase();
/** Random per-run password; never logged. */
const newPassword = () => randomBytes(12).toString('base64url');

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

/** Boots the real AppModule with the production prefix, CORS and validation (see src/app.setup.ts). */
export async function createTestApp(opts: { discovery?: boolean; override?: { provide: unknown; useClass: new (...args: any[]) => unknown } } = {}): Promise<TestApp> {
  let builder = Test.createTestingModule({ imports: opts.discovery ? [AppModule, DiscoveryModule] : [AppModule] });
  if (opts.override) builder = builder.overrideProvider(opts.override.provide).useClass(opts.override.useClass);
  const mod = await builder.compile();
  const app = configureApp(mod.createNestApplication());
  await app.init();
  return {
    app,
    prisma: app.get(PrismaService),
    http: () => request(app.getHttpServer()),
    close: () => app.close(),
  };
}

export interface TestUser { id: string; username: string; password: string }
export interface TestTenant { id: string; code: string; adminRoleId: string; roles: Record<RoleKey, string>; admin: TestUser }

/** An invented company with its 12 seeded roles and one admin user, like the seed creates. */
export async function makeTenant(prisma: PrismaService, label = 'Test Co'): Promise<TestTenant> {
  const code = `T${uniq()}`;
  const tenant = await prisma.tenant.create({ data: { code, name: `${label} ${code}`, settings: DEFAULT_SETTINGS as object } });
  const roles = await provisionTenantRoles(prisma, tenant.id);
  const admin = await makeUser(prisma, tenant.id, [roles.admin], 'admin');
  return { id: tenant.id, code, adminRoleId: roles.admin, roles, admin };
}

export async function makeRole(
  prisma: PrismaService, tenantId: string, permissions: string[],
  opts: { name?: string; hidden?: string[]; limits?: Record<string, number | null> } = {},
): Promise<string> {
  const role = await prisma.role.create({
    data: {
      tenantId, name: opts.name ?? `Role ${uniq()}`,
      permissions: { create: permissions.map((permission) => ({ tenantId, permission, approvalLimit: opts.limits?.[permission] ?? null })) },
      hiddenFields: { create: (opts.hidden ?? []).map((field) => ({ tenantId, field })) },
    },
  });
  return role.id;
}

export async function makeUser(prisma: PrismaService, tenantId: string, roleIds: string[], prefix = 'user'): Promise<TestUser> {
  const username = `${prefix}${uniq().toLowerCase()}`;
  const password = newPassword();
  const user = await prisma.user.create({
    data: {
      tenantId, username, fullName: `Sample ${prefix}`,
      passwordHash: await bcrypt.hash(password, 4), // low cost: test speed only
      roles: { create: roleIds.map((roleId) => ({ roleId, tenantId })) },
    },
  });
  return { id: user.id, username, password };
}

export interface Session { accessToken: string; refreshToken: string }

/** Signs in through the real login endpoint. */
export async function signIn(t: TestApp, tenantCode: string, user: TestUser): Promise<Session> {
  const res = await t.http().post('/api/v1/auth/login').send({ tenant: tenantCode, username: user.username, password: user.password });
  if (res.status !== 200) throw new Error(`login failed for ${user.username}: ${res.status}`);
  return { accessToken: res.body.accessToken, refreshToken: res.body.refreshToken };
}

export const bearer = (s: Session | string) => ({ Authorization: `Bearer ${typeof s === 'string' ? s : s.accessToken}` });
