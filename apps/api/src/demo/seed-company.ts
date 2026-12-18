/**
 * The demo companies (invented sample data): a main company with one user per role, branches, masters, number series,
 * approval rules and master BOMs, and a second company to check tenant isolation. Safe to run twice: every row is found
 * by its natural key first. Used by `npm run seed:demo` (prisma/seed-demo.ts) and the staging seed (staging/seed-staging.ts).
 * Takes no password: the caller gives the hash of each user's password and prints the password itself, never stores it.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { DEFAULT_SERIES, DEFAULT_SETTINGS } from '@erp/shared';
import { provisionTenantRoles } from '../roles/provision';
import { provisionStandardData } from '../masters/standard-data';
import {
  DEMO_APPROVAL_RULES, DEMO_BOMS, DEMO_BRANCH_SERIES, DEMO_BRANCHES, DEMO_CITIES, DEMO_GODOWNS, DEMO_GRANTS,
  DEMO_HIDDEN_FIELDS, DEMO_HSN, DEMO_HSN_RATE_FROM, DEMO_INVOICE_SERIES, DEMO_ITEMS, DEMO_LEDGERS, DEMO_LOCATIONS, DEMO_MACHINES,
  DEMO_PARTIES, DEMO_PAYMENT_TERMS, DEMO_TENANT, DEMO_USERS, financialYearOf, OTHER_TENANT,
} from './demo-data';

const D = (n: number) => new Prisma.Decimal(n);

export interface SeedCompanyOptions {
  /** The bcrypt hash of a user's password; called once per user. */
  hashFor: (username: string, tenantCode: string) => Promise<string>;
  /** Code and name of the two companies (default: the demo ones). */
  names?: { main: { code: string; name: string }; other: { code: string; name: string } };
  /** Settings merged over the defaults when a company is created (staging: the test providers). */
  settings?: Record<string, unknown>;
}

async function tenantWithBasics(prisma: PrismaClient, code: string, name: string, fy: ReturnType<typeof financialYearOf>, extra: Record<string, unknown> = {}) {
  const tenant = await prisma.tenant.upsert({ where: { code }, update: {}, create: { code, name, settings: { ...DEFAULT_SETTINGS, ...extra } as any } });
  await prisma.financialYear.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: fy.code } },
    update: {},
    create: { tenantId: tenant.id, code: fy.code, startDate: new Date(fy.start), endDate: new Date(fy.end), isCurrent: true },
  });
  await provisionStandardData(prisma, tenant.id);
  const roles = await provisionTenantRoles(prisma, tenant.id);
  return { tenant, roles };
}

/** Loads the two companies; returns what it made, as lines for the console (no password in them). */
export async function seedDemoCompanies(prisma: PrismaClient, opts: SeedCompanyOptions): Promise<string[]> {
  const { hashFor, settings = {} } = opts;
  const names = opts.names ?? { main: DEMO_TENANT, other: OTHER_TENANT };
  const fy = financialYearOf(new Date());

  const { tenant, roles } = await tenantWithBasics(prisma, names.main.code, names.main.name, fy, settings);
  const t = tenant.id;

  // Geography: states by GST code, then the demo cities.
  const states = new Map((await prisma.state.findMany({ where: { tenantId: t } })).map((s) => [s.gstStateCode, s]));
  const cities = new Map<string, { id: string; stateId: string }>();
  for (const c of DEMO_CITIES) {
    const st = states.get(c.state)!;
    const row = await prisma.city.upsert({
      where: { tenantId_stateId_name: { tenantId: t, stateId: st.id, name: c.name } },
      update: {},
      create: { tenantId: t, stateId: st.id, name: c.name, stdCode: c.std },
    });
    cities.set(c.name, row);
  }

  // Branches.
  const branches = new Map<string, string>();
  for (const b of DEMO_BRANCHES) {
    const st = states.get(b.gstin.slice(0, 2))!;
    const row = await prisma.branch.upsert({
      where: { tenantId_code: { tenantId: t, code: b.code } },
      update: {},
      create: { tenantId: t, code: b.code, name: b.name, gstin: b.gstin, stateId: st.id, stateCode: st.gstStateCode, address: `${b.city} (sample address)` },
    });
    branches.set(b.code, row.id);
  }

  // Users: one per role; reporting line set after all exist.
  const users = new Map<string, string>();
  for (const u of DEMO_USERS) {
    const row = await prisma.user.upsert({
      where: { tenantId_username: { tenantId: t, username: u.username } },
      update: {},
      create: {
        tenantId: t, username: u.username, fullName: u.fullName, email: `${u.username}@demo.invalid`, passwordHash: await hashFor(u.username, names.main.code),
        roles: { create: [{ tenantId: t, roleId: roles[u.role] }] },
        branches: { create: u.branches.map((code) => ({ tenantId: t, branchId: branches.get(code)! })) },
      },
    });
    users.set(u.username, row.id);
  }
  for (const u of DEMO_USERS.filter((x) => x.reportsTo)) {
    await prisma.user.update({ where: { id: users.get(u.username)!, tenantId: t }, data: { reportsToId: users.get(u.reportsTo!)! } });
  }
  const admin = users.get('admin')!;

  // Role rights: hidden fields, extra grants with approval limits.
  for (const [role, fields] of Object.entries(DEMO_HIDDEN_FIELDS)) {
    for (const field of fields!) {
      const roleId = roles[role as keyof typeof roles];
      await prisma.roleHiddenField.upsert({ where: { roleId_field: { roleId, field } }, update: {}, create: { tenantId: t, roleId, field } });
    }
  }
  for (const [role, grants] of Object.entries(DEMO_GRANTS)) {
    const roleId = roles[role as keyof typeof roles];
    for (const g of grants!) {
      const approvalLimit = g.limit === undefined || g.limit === null ? null : D(g.limit);
      await prisma.rolePermission.upsert({
        where: { roleId_permission: { roleId, permission: g.key } },
        update: {},
        create: { tenantId: t, roleId, permission: g.key, approvalLimit },
      });
    }
  }

  // Approval rules (found by type, step, band and role).
  for (const r of DEMO_APPROVAL_RULES) {
    const where = { tenantId: t, docType: r.docType, step: r.step, minAmount: D(r.min), maxAmount: r.max === null ? null : D(r.max), roleId: roles[r.role] };
    if (!(await prisma.approvalRule.findFirst({ where }))) await prisma.approvalRule.create({ data: { ...where, createdBy: admin } });
  }

  // Number series: per branch, and invoices per GSTIN.
  for (const branchId of branches.values()) {
    for (const docType of DEMO_BRANCH_SERIES) {
      const where = { tenantId: t, branchId, docType, fyCode: fy.code };
      if (!(await prisma.numberSeries.findFirst({ where }))) await prisma.numberSeries.create({ data: { ...where, pattern: DEFAULT_SERIES[docType] } });
    }
  }
  for (const gstin of new Set(DEMO_BRANCHES.map((b) => b.gstin))) {
    for (const docType of DEMO_INVOICE_SERIES) {
      const where = { tenantId: t, gstin, docType, fyCode: fy.code };
      if (!(await prisma.numberSeries.findFirst({ where }))) await prisma.numberSeries.create({ data: { ...where, pattern: DEFAULT_SERIES[docType] } });
    }
  }

  // Payment terms, HSN codes with dated rates, items, parties, ledgers, godowns, machines.
  const terms = new Map<string, string>();
  for (const p of DEMO_PAYMENT_TERMS) {
    const row = await prisma.paymentTerm.upsert({
      where: { tenantId_code: { tenantId: t, code: p.code } },
      update: {},
      create: { tenantId: t, code: p.code, name: p.name, advancePct: D(p.advancePct), balancePct: D(p.balancePct), trigger: p.trigger, days: p.days },
    });
    terms.set(p.code, row.id);
  }
  const taxes = new Map((await prisma.tax.findMany({ where: { tenantId: t } })).map((x) => [x.code, x.id]));
  const hsns = new Map<string, string>();
  for (const h of DEMO_HSN) {
    const taxId = taxes.get(h.tax)!;
    const row = await prisma.hsn.upsert({
      where: { tenantId_code: { tenantId: t, code: h.code } },
      update: {},
      create: { tenantId: t, code: h.code, description: h.description, isService: !!h.isService, taxId },
    });
    await prisma.hsnRate.upsert({
      where: { tenantId_hsnId_effectiveFrom: { tenantId: t, hsnId: row.id, effectiveFrom: new Date(DEMO_HSN_RATE_FROM) } },
      update: {},
      create: { tenantId: t, hsnId: row.id, taxId, effectiveFrom: new Date(DEMO_HSN_RATE_FROM) },
    });
    hsns.set(h.code, row.id);
  }
  const uoms = new Map((await prisma.uom.findMany({ where: { tenantId: t } })).map((x) => [x.code, x.id]));
  const items = new Map<string, { id: string; uomId: string }>();
  for (const i of DEMO_ITEMS) {
    const row = await prisma.item.upsert({
      where: { tenantId_code: { tenantId: t, code: i.code } },
      update: {},
      create: { tenantId: t, code: i.code, name: i.name, uomId: uoms.get(i.uom)!, hsnId: hsns.get(i.hsn)!, salesRate: D(i.salesRate), purchaseRate: D(i.purchaseRate), enteredBy: admin, approvedBy: admin, approvedAt: new Date() },
    });
    items.set(i.code, row);
  }
  for (const p of DEMO_PARTIES) {
    const city = cities.get(p.city)!;
    await prisma.party.upsert({
      where: { tenantId_code: { tenantId: t, code: p.code } },
      update: {},
      create: {
        tenantId: t, code: p.code, name: p.name, type: p.type, gstin: p.gstin, pan: p.gstin.slice(2, 12), cityId: city.id, stateId: city.stateId,
        paymentTermId: terms.get(p.term)!, phone: '+91 90000 00000', email: `${p.code.toLowerCase()}@sample.invalid`,
        marketingUserId: p.marketing ? users.get(p.marketing)! : null, enteredBy: admin, approvedBy: admin, approvedAt: new Date(),
      },
    });
  }
  for (const l of DEMO_LEDGERS) {
    await prisma.ledger.upsert({
      where: { tenantId_code: { tenantId: t, code: l.code } },
      update: {},
      create: { tenantId: t, code: l.code, name: l.name, group: l.group, openingBalance: D(l.openingBalance), enteredBy: admin, approvedBy: admin, approvedAt: new Date() },
    });
  }
  for (const g of DEMO_GODOWNS) {
    await prisma.godown.upsert({
      where: { tenantId_code: { tenantId: t, code: g.code } },
      update: {},
      create: { tenantId: t, branchId: branches.get(g.branch)!, code: g.code, name: g.name },
    });
  }
  for (const l of DEMO_LOCATIONS) {
    const godown = await prisma.godown.findFirstOrThrow({ where: { tenantId: t, code: l.godown }, select: { id: true } });
    const type = await prisma.locationType.findFirstOrThrow({ where: { tenantId: t, code: l.type }, select: { id: true } });
    await prisma.location.upsert({
      where: { tenantId_godownId_code: { tenantId: t, godownId: godown.id, code: l.code } },
      update: {},
      create: { tenantId: t, godownId: godown.id, locationTypeId: type.id, code: l.code, name: l.name, isRejected: !!l.isRejected },
    });
  }
  for (const m of DEMO_MACHINES) {
    await prisma.machine.upsert({ where: { tenantId_model: { tenantId: t, model: m.model } }, update: {}, create: { tenantId: t, ...m } });
  }

  // Master BOMs, authorised (entered by Design, approved by Admin): only once the BOM tables exist (slice 2c).
  const [{ exists }] = await prisma.$queryRaw<{ exists: boolean }[]>`SELECT to_regclass('public.prd_bom') IS NOT NULL AS exists`;
  let bomNote = 'skipped (BOM tables not migrated yet: slice 2c)';
  if (exists) {
    for (const b of DEMO_BOMS) {
      const product = items.get(b.product)!;
      const inserted = await prisma.$queryRaw<{ id: string }[]>`
        INSERT INTO prd_bom (id, tenant_id, item_id, name, status, revision, entered_by, auth_by, auth_at, created_by, updated_by)
        VALUES (gen_random_uuid(), ${t}::uuid, ${product.id}::uuid, ${b.name}, 'AU', 0, ${users.get('design1')}::uuid, ${admin}::uuid, now(), ${users.get('design1')}::uuid, ${admin}::uuid)
        ON CONFLICT (tenant_id, item_id) DO NOTHING RETURNING id`;
      if (!inserted.length) continue;
      let seq = 0;
      for (const l of b.lines) {
        const part = items.get(l.item)!;
        seq += 10;
        await prisma.$executeRaw`
          INSERT INTO prd_bom_line (id, tenant_id, bom_id, seq, item_id, qty, uom_id, scrap_pct)
          VALUES (gen_random_uuid(), ${t}::uuid, ${inserted[0].id}::uuid, ${seq}, ${part.id}::uuid, ${l.qty}, ${part.uomId}::uuid, ${l.scrapPct ?? 0})`;
      }
    }
    bomNote = `${DEMO_BOMS.length} master BOMs (authorised)`;
  }

  // The second company: its own admin, one branch and one customer, to check tenant isolation.
  const other = await tenantWithBasics(prisma, names.other.code, names.other.name, fy, settings);
  const o = other.tenant.id;
  const oState = await prisma.state.findFirstOrThrow({ where: { tenantId: o, gstStateCode: '27' } });
  const oBranch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: o, code: 'HO' } },
    update: {},
    create: { tenantId: o, code: 'HO', name: 'Other Head Office', gstin: '27AAACO9999K1Z2', stateId: oState.id, stateCode: '27' },
  });
  await prisma.user.upsert({
    where: { tenantId_username: { tenantId: o, username: 'admin' } },
    update: {},
    create: {
      tenantId: o, username: 'admin', fullName: 'Other Admin', passwordHash: await hashFor('admin', names.other.code),
      roles: { create: [{ tenantId: o, roleId: other.roles.admin }] }, branches: { create: [{ tenantId: o, branchId: oBranch.id }] },
    },
  });
  await prisma.party.upsert({
    where: { tenantId_code: { tenantId: o, code: 'OTHER-C1' } },
    update: {},
    create: { tenantId: o, code: 'OTHER-C1', name: 'Other Company Customer', type: 'CUSTOMER', stateId: oState.id },
  });

  return [
    `Company ${names.main.code} (${names.main.name}), year ${fy.code}: ${DEMO_BRANCHES.length} branches, ${DEMO_USERS.length} users, ` +
      `${DEMO_PARTIES.length} parties, ${DEMO_ITEMS.length} items, ${bomNote}.`,
    `Second company ${names.other.code} (${names.other.name}): user admin, party OTHER-C1.`,
  ];
}
