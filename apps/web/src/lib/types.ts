import type { TenantSettings as SharedSettings } from '@erp/shared';

/** API shapes used by the web app (mirror apps/api responses). Decimals arrive as strings. */

export interface Profile {
  userId: string;
  tenantId: string;
  username: string;
  fullName: string;
  tenantName: string;
  tenantCode: string;
  permissions: string[];
  isAdmin: boolean;
  hiddenFields: string[];
}

/** Every list endpoint returns this envelope. */
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }

export interface Party {
  id: string; code: string; name: string; type: 'CUSTOMER' | 'VENDOR' | 'BOTH';
  gstin: string | null; pan: string | null; city: string | null; state: string | null;
  phone: string | null; email: string | null; creditDays: number; isActive: boolean; rowVersion: number;
}

export interface Item {
  id: string; code: string; name: string; uom: string; hsn: string | null;
  gstRate: string; salesRate: string; purchaseRate?: string; isActive: boolean; rowVersion: number;
}

export interface Ledger {
  id: string; code: string; name: string; group: 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE';
  openingBalance: string; isActive: boolean; rowVersion: number;
}

export interface Role {
  id: string; key: string | null; name: string; description: string | null; isSystem: boolean; isActive: boolean; rowVersion: number;
  permissions: { permission: string; approvalLimit: string | null }[];
  hiddenFields: { field: string }[];
  _count: { users: number };
}

export interface User {
  id: string; username: string; fullName: string; email: string | null; isActive: boolean; rowVersion: number;
  roles: { role: { id: string; name: string } }[];
}

/** Settings as GET /settings returns them: the company's settings plus the rowVersion to send back on save. */
export type TenantSettings = SharedSettings & { rowVersion: number };

export interface AuditRow {
  id: string; userId: string | null; username: string | null; action: string; entity: string;
  entityId: string | null; before: unknown; after: unknown; createdAt: string;
}

export interface ImportReport {
  dryRun: boolean; total: number; valid: number; duplicates: number; created: number;
  errors: { row: number; message: string }[];
}
