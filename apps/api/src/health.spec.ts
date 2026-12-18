import { createServer, Server } from 'net';
import { AddressInfo } from 'net';
import { pingRedis, redisProblems } from './health';

/** A fake Redis: answers +PONG to PING, +OK to AUTH with the right password, -ERR otherwise. */
function fakeRedis(password?: string): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((sock) => {
      let authed = !password;
      sock.on('data', (d) => {
        const text = d.toString();
        // Real Redis refuses a malformed frame: every command is *N then $len bulk strings.
        if (!/^(\*\d+\r\n(\$\d+\r\n[^\r]*\r\n)+)+$/.test(text)) { sock.write('-ERR Protocol error\r\n'); return; }
        let out = '';
        if (text.includes('AUTH')) { if (password && text.includes(password)) { authed = true; out += '+OK\r\n'; } else out += '-ERR invalid password\r\n'; }
        if (text.includes('PING')) out += authed ? '+PONG\r\n' : '-NOAUTH Authentication required\r\n';
        sock.write(out);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `redis://${password ? `:${password}@` : ''}127.0.0.1:${(server.address() as AddressInfo).port}` }));
  });
}

describe('readiness: Redis (6f2)', () => {
  it('is ready when Redis answers PING, with or without a password', async () => {
    const a = await fakeRedis();
    expect(await pingRedis(a.url)).toBe(true);
    a.server.close();
    const b = await fakeRedis('s3cret-for-test');
    expect(await pingRedis(b.url)).toBe(true);
    b.server.close();
  });

  it('is not ready when the password is wrong, nothing listens, or the URL is not a URL', async () => {
    const b = await fakeRedis('right-one');
    expect(await pingRedis(b.url.replace('right-one', 'wrong-one'))).toBe(false);
    b.server.close();
    expect(await pingRedis('redis://127.0.0.1:1')).toBe(false);
    expect(await pingRedis('not a url')).toBe(false);
  });

  it('asks nothing when REDIS_URL is not set, and names Redis in the problem when it does not answer', async () => {
    const never = jest.fn(async () => false);
    expect(await redisProblems(undefined, never)).toEqual([]);
    expect(never).not.toHaveBeenCalled();
    expect(await redisProblems('redis://x:1', async () => false)).toEqual(['Redis does not answer']);
    expect(await redisProblems('redis://x:1', async () => true)).toEqual([]);
  });
});
