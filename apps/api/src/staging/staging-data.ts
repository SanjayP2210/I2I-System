import { randomBytes } from 'crypto';

/** The two sample companies of the staging seed (seed-staging.ts). Invented names; no real client. */
export const STAGING_COMPANIES = {
  main: { code: 'ABC', name: 'ABC Traders (sample)' },
  other: { code: 'XYZ', name: 'XYZ Industries (sample)' },
} as const;

/** The test providers, so every e-invoice and message flow can be tried and nothing leaves the server. */
export const STAGING_SETTINGS = {
  gsp: { enabled: true, provider: 'FAKE' },
  messaging: { emailProvider: 'FAKE', smsProvider: 'FAKE', emailFrom: 'noreply@staging.invalid', emailFromName: 'ABC Traders (sample)', smsSenderId: 'ABCTRD' },
};

/** A password of 20 letters and digits from the system's random source; never written anywhere but the console. */
export const generatePassword = () => randomBytes(15).toString('base64url').replace(/[-_]/g, 'x');
