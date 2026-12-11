import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * Encrypts company secrets at rest (GSP credentials, 01 #10) with AES-256-GCM. The key comes from the environment
 * variable GSP_CREDENTIALS_KEY (32 bytes as 64 hex characters or base64), never from code or the database. The stored
 * text is `v1:<iv>:<tag>:<data>` in base64, so a wrong key or a changed value fails to open instead of giving rubbish.
 */
export class SecretBoxError extends Error {}

export function secretKey(raw = process.env.GSP_CREDENTIALS_KEY): Buffer {
  if (!raw) throw new SecretBoxError('GSP_CREDENTIALS_KEY is not set: the server cannot store GSP credentials');
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new SecretBoxError('GSP_CREDENTIALS_KEY must be 32 bytes (64 hex characters or base64)');
  return key;
}

export function seal(plain: string, key: Buffer = secretKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function open(sealed: string, key: Buffer = secretKey()): string {
  const [v, iv, tag, data] = sealed.split(':');
  if (v !== 'v1' || !iv || !tag || data === undefined) throw new SecretBoxError('Stored secret is not in a known format');
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    throw new SecretBoxError('Stored secret cannot be opened with this key');
  }
}
