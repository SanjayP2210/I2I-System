/** Registered Devices rules (05_ROLES_PERMISSIONS). Pure, shared by the API and the web app; unit-tested in apps/api/src/devices/devices.spec.ts. */
export const DEVICE_STATUSES = ['REQUESTED', 'APPROVED', 'BLOCKED'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];
export const DEVICE_STATUS_LABELS: Record<DeviceStatus, string> = { REQUESTED: 'Waiting for approval', APPROVED: 'Approved', BLOCKED: 'Blocked' };

/** Why a device was approved without an Admin deciding. */
export type DeviceExemption = 'RULE_OFF' | 'ADMIN' | 'FIRST_SIGN_IN';

/**
 * The status a sign-in gives a device. A blocked device stays blocked and an approved one approved. A new device, or
 * one still waiting, is approved at once when the company does not require approval, when
 * the user is an Admin, or when no device of the company is approved yet (the first sign-in of a new company), so
 * nobody is locked out; otherwise it is requested and the sign-in is held.
 */
export function deviceAtSignIn(p: { known?: DeviceStatus | null; ruleOn: boolean; isAdmin: boolean; companyHasApprovedDevice: boolean }):
  { status: DeviceStatus; exemption?: DeviceExemption } {
  if (p.known === 'BLOCKED') return { status: 'BLOCKED' };
  if (p.known === 'APPROVED') return { status: 'APPROVED' };
  // A new device, or one still waiting:
  if (!p.ruleOn) return { status: 'APPROVED', exemption: 'RULE_OFF' };
  if (p.isAdmin) return { status: 'APPROVED', exemption: 'ADMIN' };
  if (!p.companyHasApprovedDevice) return { status: 'APPROVED', exemption: 'FIRST_SIGN_IN' };
  return { status: 'REQUESTED' };
}
