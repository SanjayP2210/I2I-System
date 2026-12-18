import * as path from 'path';
import { scanDir, scanSource, tenantModels } from './tenant-scan';

const api = path.join(__dirname, '..', '..');
const models = tenantModels(path.join(api, 'prisma', 'schema.prisma'));

describe('tenant scope lint (6f2)', () => {
  it('knows the tenant-owned tables', () => {
    expect(models.has('invoice')).toBe(true);
    expect(models.has('order')).toBe(true);
    expect(models.has('tenant')).toBe(false);
  });

  it('flags a lookup or update by id alone', () => {
    const bad = `class A { async f(db: any, id: string) {
      await db.invoice.findFirst({ where: { id } });
      await db.order.update({ where: { id }, data: {} });
      await db.note.deleteMany({ where: { id: { in: [id] } } });
    } }`;
    expect(scanSource('x.ts', bad, models).map((f) => f.line)).toEqual([2, 3, 4]);
  });

  it('accepts a where that names the company, a service scope spread, a marked queue lookup, and a table with no company', () => {
    const good = `class A { async f(db: any, u: any, id: string) {
      await db.invoice.findFirst({ where: { id, tenantId: u.tenantId } });
      await db.order.update({ where: { tenantId: u.tenantId, id }, data: {} });
      await db.note.findFirst({ where: { id, ...this.where(u) } });
      // tenant-scan: ok queue job: the id comes from the queue
      await db.message.findUnique({ where: { id } });
      await db.tenant.findUnique({ where: { id } });
    } }`;
    expect(scanSource('x.ts', good, models)).toEqual([]);
  });

  it('finds no lookup by id without a company in the API source (a new one fails this test)', () => {
    const found = scanDir(path.join(api, 'src'), models);
    expect(found.map((f) => `${f.file}:${f.line} ${f.text}`)).toEqual([]);
  });
});
