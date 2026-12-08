import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthUser } from './auth';

/** Role hidden fields are stored snake_case (purchase_rate); API rows use camelCase (purchaseRate). */
const toCamel = (field: string) => field.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** Returns a copy of the row without any field the caller's roles hide. */
export function stripHidden<T extends object>(row: T, hidden: ReadonlySet<string>): T {
  if (!hidden.size) return row;
  const copy = { ...row } as Record<string, unknown>;
  for (const f of hidden) delete copy[toCamel(f)];
  return copy as T;
}

@Injectable()
export class HiddenFieldsService {
  constructor(private prisma: PrismaService) {}

  /** Fields hidden from this user by any of their roles. Admin sees everything. */
  async forUser(u: AuthUser): Promise<Set<string>> {
    if (u.isAdmin) return new Set();
    const rows = await this.prisma.roleHiddenField.findMany({
      where: { tenantId: u.tenantId, role: { tenantId: u.tenantId, isActive: true, users: { some: { userId: u.userId } } } },
    });
    return new Set(rows.map((r) => r.field));
  }
}
