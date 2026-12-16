import { ForbiddenException } from '@nestjs/common';
import { refuseAudited } from './refusal';

describe('refuseAudited', () => {
  it('writes the audit entry outside any transaction (no client passed), then throws the refusal', async () => {
    const audit = { log: jest.fn().mockResolvedValue({ id: 'a1' }) };
    const entry = { tenantId: 't1', userId: 'u1', action: 'APPROVE_REFUSED', entity: 'qc.inspection', entityId: 'd1', reason: 'maker' };
    const err = new ForbiddenException({ code: 'MAKER_CHECKER', message: 'Another user must approve it' });
    await expect(refuseAudited(audit, entry, err)).rejects.toBe(err);
    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log.mock.calls[0]).toEqual([entry]); // one argument: never the transaction client
  });
});
