/** Client-side permission checks. They only hide what the server would refuse; the server is the authority. */

export interface PermissionHolder {
  isAdmin: boolean;
  permissions: string[];
  hiddenFields: string[];
}

export function can(user: PermissionHolder | null | undefined, permission: string): boolean {
  if (!user) return false;
  return user.isAdmin || user.permissions.includes(permission);
}

/** True if the user's roles hide this field (snake_case name, e.g. purchase_rate). Admin sees all. */
export function isHidden(user: PermissionHolder | null | undefined, field: string): boolean {
  if (!user || user.isAdmin) return false;
  return user.hiddenFields.includes(field);
}
