import { describe, expect, it } from 'vitest';
import { bulkPayload, canRetry, emptyBulk, emptyTemplate, progressText, templateFormError, templatePayload } from './communicationForm';

describe('communication forms (5g)', () => {
  it('a template: code and name, a subject on an email only, known fields', () => {
    const f = { ...emptyTemplate(), code: 'hi', name: 'Hello', subject: 'Hello {{party_name}}', body: 'Regards, {{company}}' };
    expect(templateFormError(emptyTemplate())).toMatch(/code and the name/);
    expect(templateFormError(f)).toBeNull();
    expect(templateFormError({ ...f, subject: '' })).toMatch(/subject/);
    expect(templateFormError({ ...f, body: '{{salary}}' })).toMatch(/Unknown field/);
    const sms = templatePayload({ ...f, channel: 'SMS', dltTemplateId: ' 1107 ' });
    expect(sms).not.toHaveProperty('subject');
    expect(sms).toMatchObject({ dltTemplateId: '1107' });
  });
  it('an audience names parties only when some are chosen', () => {
    const f = { ...emptyBulk('2026-09-01'), templateId: 't' };
    expect(bulkPayload(f).audience).toEqual({ partyType: 'CUSTOMER', stateId: null });
    expect(bulkPayload({ ...f, parties: [{ id: 'p', code: 'P', name: 'P' }] }).audience).toMatchObject({ partyIds: ['p'] });
  });
  it('retry for a failed message with the right; progress in words', () => {
    const u = { permissions: ['sys.message.create'], hiddenFields: [] } as never;
    expect([canRetry(u, { status: 'FAILED' }), canRetry(u, { status: 'SENT' }), canRetry(null, { status: 'FAILED' })]).toEqual([true, false, false]);
    expect(progressText({ SENT: 3, FAILED: 1 })).toBe('3 sent, 1 failed');
    expect(progressText(undefined)).toBe('None queued');
  });
});
