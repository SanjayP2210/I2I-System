import { ConflictException } from '@nestjs/common';
import { AuthUser } from './auth';

/**
 * Optimistic locking. Updates run as updateMany({ where: { id, tenantId, rowVersion }, data: versionBump(u) ... });
 * a count of 0 (after the row was already found in this tenant) means someone else saved first.
 */
export function assertVersionMatched(count: number): void {
  if (count === 0) {
    throw new ConflictException({ code: 'VERSION_CONFLICT', message: 'This record was changed by someone else. Reload it and try again.' });
  }
}

/** Fields every versioned update must set. */
export function versionBump(u: AuthUser) {
  return { rowVersion: { increment: 1 }, updatedBy: u.userId };
}
