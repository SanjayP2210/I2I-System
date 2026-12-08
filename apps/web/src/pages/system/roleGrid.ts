/** Pure rules for the Role Master grid, kept apart from React so they can be unit tested. */

export const permKey = (module: string, resource: string, action: string) => `${module}.${resource}.${action}`;

/** One row of the grid: a screen and the actions it offers (from the catalog). */
export interface GridRow { module: string; resource: string; actions: readonly string[] }

const viewOf = (key: string) => `${key.slice(0, key.lastIndexOf('.'))}.view`;

/** Locked keys (Admin's Role Master: Edit and Users: Edit) stay ticked, with the View of their screen. */
export function withLocks(selected: ReadonlySet<string>, locked: ReadonlySet<string>): Set<string> {
  const next = new Set(selected);
  for (const k of locked) { next.add(k); next.add(viewOf(k)); }
  return next;
}

/**
 * Toggles one cell. Any action implies View; clearing View clears the whole row (no "edit without view").
 * Locked keys never change. Returns a new set.
 */
export function toggleCell(selected: ReadonlySet<string>, row: GridRow, action: string, locked: ReadonlySet<string> = new Set()): Set<string> {
  const key = permKey(row.module, row.resource, action);
  if (locked.has(key)) return new Set(selected);
  const next = new Set(selected);
  if (next.has(key)) {
    next.delete(key);
    if (action === 'view') for (const a of row.actions) next.delete(permKey(row.module, row.resource, a));
  } else {
    next.add(key);
    if (row.actions.includes('view')) next.add(permKey(row.module, row.resource, 'view'));
  }
  return withLocks(next, locked);
}

/** Selects every action on a row, or clears the row if it is already full (locked keys stay). */
export function toggleRow(selected: ReadonlySet<string>, row: GridRow, locked: ReadonlySet<string> = new Set()): Set<string> {
  const next = new Set(selected);
  const keys = row.actions.map((a) => permKey(row.module, row.resource, a));
  const full = keys.every((k) => next.has(k));
  for (const k of keys) full ? next.delete(k) : next.add(k);
  return withLocks(next, locked);
}

/** True if a cell cannot be changed: a locked key, or the View of a screen with a locked key. */
export function isLockedCell(key: string, locked: ReadonlySet<string>): boolean {
  if (locked.has(key)) return true;
  return key.endsWith('.view') && [...locked].some((k) => viewOf(k) === key);
}

/**
 * Approval limits for the API: only for Approve permissions that are selected and have a number.
 * Blank means unlimited, so it is left out.
 */
export function limitsForSave(selected: ReadonlySet<string>, limits: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(limits)) {
    if (!selected.has(k) || !k.endsWith('.approve') || v.trim() === '') continue;
    out[k] = Number(v);
  }
  return out;
}

/** Limit values that are not a non-negative number with at most 2 decimals. */
export function invalidLimits(selected: ReadonlySet<string>, limits: Record<string, string>): string[] {
  return Object.entries(limits)
    .filter(([k, v]) => selected.has(k) && v.trim() !== '' && !/^\d+(\.\d{1,2})?$/.test(v.trim()))
    .map(([k]) => k);
}
