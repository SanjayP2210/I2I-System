/** Client-side permission checks. They only hide what the server would refuse; the server is the authority. */

export interface PermissionHolder {
  permissions: string[];
  hiddenFields: string[];
}

/**
 * True if the user holds the permission. Admin is no exception: its rights come from its role, which can be
 * edited in Role Master, so the list from the server is the whole truth.
 */
export function can(user: PermissionHolder | null | undefined, permission: string): boolean {
  return !!user && user.permissions.includes(permission);
}

/** True if the user's roles hide this field (snake_case name, e.g. purchase_rate). */
export function isHidden(user: PermissionHolder | null | undefined, field: string): boolean {
  return !!user && user.hiddenFields.includes(field);
}
