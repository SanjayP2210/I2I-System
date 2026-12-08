/** Pure rules for the Role Master grid, kept apart from React so they can be unit tested. */

export const permKey = (module: string, resource: string, action: string) => `${module}.${resource}.${action}`;

/**
 * Toggles one cell. Any action implies View; clearing View clears the whole row (no "edit without view").
 * Returns a new set.
 */
export function toggleCell(selected: ReadonlySet<string>, module: string, resource: string, action: string, actions: readonly string[]): Set<string> {
  const next = new Set(selected);
  const key = permKey(module, resource, action);
  if (next.has(key)) {
    next.delete(key);
    if (action === 'view') for (const a of actions) next.delete(permKey(module, resource, a));
  } else {
    next.add(key);
    next.add(permKey(module, resource, 'view'));
  }
  return next;
}

/** Selects every action on a row, or clears the row if it is already full. */
export function toggleRow(selected: ReadonlySet<string>, module: string, resource: string, actions: readonly string[]): Set<string> {
  const next = new Set(selected);
  const keys = actions.map((a) => permKey(module, resource, a));
  const full = keys.every((k) => next.has(k));
  for (const k of keys) full ? next.delete(k) : next.add(k);
  return next;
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
