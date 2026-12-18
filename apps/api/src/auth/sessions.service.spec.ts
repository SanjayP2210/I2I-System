import { reuseGraceSeconds } from './sessions.service';

describe('refresh token reuse grace (6f2)', () => {
  it('defaults to 10 seconds, takes a setting, and 0 means every replay ends the session', () => {
    expect(reuseGraceSeconds({} as NodeJS.ProcessEnv)).toBe(10);
    expect(reuseGraceSeconds({ REFRESH_REUSE_GRACE_SECONDS: '30' } as unknown as NodeJS.ProcessEnv)).toBe(30);
    expect(reuseGraceSeconds({ REFRESH_REUSE_GRACE_SECONDS: '0' } as unknown as NodeJS.ProcessEnv)).toBe(0);
    expect(reuseGraceSeconds({ REFRESH_REUSE_GRACE_SECONDS: 'x' } as unknown as NodeJS.ProcessEnv)).toBe(10);
  });
});
