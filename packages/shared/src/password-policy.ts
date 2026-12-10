/**
 * Password policy (05_ROLES_PERMISSIONS, Sign-in security). The minimum length is a company setting
 * (passwordMinLength); a password may not be, or contain, the username, and may not be a common password.
 * Used by the API on every password set (user create, reset, own change) and by the web app for hints.
 */

/** Lowest minimum a company may choose, and the default. */
export const PASSWORD_MIN_LENGTH_FLOOR = 8;
export const PASSWORD_MAX_LENGTH = 200;

/**
 * Passwords found at the top of published breach lists, plus product words. Compared case-insensitively, also with
 * trailing digits and symbols removed ("Password123!" counts as "password").
 */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '0987654321', '111111', '11111111', '000000', '00000000',
  '123123', '123321', '654321', '666666', '7777777', '88888888', '987654321', '112233', '121212', '159753',
  'password', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'pass', 'passwd', 'password1', 'secret', 'letmein', 'welcome',
  'qwerty', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbnm', '1q2w3e4r', '1qaz2wsx', 'qazwsx', 'abc123', 'abcd1234',
  'admin', 'administrator', 'root', 'login', 'master', 'iloveyou', 'monkey', 'dragon', 'football', 'baseball',
  'cricket', 'sunshine', 'princess', 'shadow', 'superman', 'batman', 'trustno1', 'starwars', 'whatever', 'freedom',
  'hello', 'hellohello', 'changeme', 'default', 'guest', 'test', 'testtest', 'temp', 'india', 'bharat',
  'erp', 'erpsystem', 'i2i', 'i2ierp', 'company', 'office', 'welcome1', 'mypassword', 'newpassword', 'computer',
]);

export interface PasswordPolicy { minLength: number }

/** The bare word of a password: lower case, without the digits and symbols people add at the end. */
const core = (pw: string) => pw.toLowerCase().replace(/[^a-z]+$/, '');

/** Problems with a new password, in plain words; empty when it passes. */
export function passwordProblems(password: string, username: string, policy: PasswordPolicy): string[] {
  const out: string[] = [];
  const min = Math.max(PASSWORD_MIN_LENGTH_FLOOR, policy.minLength || PASSWORD_MIN_LENGTH_FLOOR);
  if (password.length < min) out.push(`Use at least ${min} characters`);
  if (password.length > PASSWORD_MAX_LENGTH) out.push(`Use at most ${PASSWORD_MAX_LENGTH} characters`);
  const user = username.trim().toLowerCase();
  if (user && password.toLowerCase().includes(user)) out.push('Do not use your username in the password');
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || (core(password).length > 0 && COMMON_PASSWORDS.has(core(password))) || /^(.)\1+$/.test(password)) {
    out.push('This password is too common: choose one that is harder to guess');
  }
  return out;
}
