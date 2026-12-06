import { describe, expect, it } from 'vitest';
import { createPublicCredentialRateLimiter } from './publicCredentialRateLimiter.js';

describe('public credential rate limiter', () => {
  it('enforces token and IP limits independently and expires both windows', () => {
    let now = 0;
    const limiter = createPublicCredentialRateLimiter({
      clock: () => now,
      keyForToken: (token) => token,
      keyForIp: (ip) => ip,
    });
    for (let i = 0; i < 10; i++)
      expect(limiter.consume({ ip: `ip-${i}`, token: 'same-token' }).allowed).toBe(true);
    expect(limiter.consume({ ip: 'another-ip', token: 'same-token' })).toMatchObject({
      allowed: false,
      dimension: 'token',
    });
    for (let i = 0; i < 30; i++)
      expect(limiter.consume({ ip: 'shared', token: `token-${i}` }).allowed).toBe(true);
    expect(limiter.consume({ ip: 'shared', token: 'token-extra' })).toMatchObject({
      allowed: false,
      dimension: 'ip',
    });
    now += 15 * 60 * 1000;
    expect(limiter.consume({ ip: 'shared', token: 'same-token' }).allowed).toBe(true);
  });

  it('releases only the successful request count and does not clear shared IP history', () => {
    const limiter = createPublicCredentialRateLimiter({
      keyForToken: (token) => token,
      keyForIp: (ip) => ip,
    });
    for (let i = 0; i < 29; i++) limiter.consume({ ip: 'shared', token: `bad-${i}` });
    const success = limiter.consume({ ip: 'shared', token: 'valid' });
    success.release();
    expect(limiter.consume({ ip: 'shared', token: 'last-allowed' }).allowed).toBe(true);
    expect(limiter.consume({ ip: 'shared', token: 'blocked' })).toMatchObject({
      allowed: false,
      dimension: 'ip',
    });
  });
});
