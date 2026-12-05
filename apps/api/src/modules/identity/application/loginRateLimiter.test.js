import { describe, expect, it } from 'vitest';
import { createLoginRateLimiter } from './loginRateLimiter.js';

describe('login rate limiting', () => {
  it('allows 15 attempts per normalized email, blocks the 16th, and expires the window', () => {
    let now = 1000;
    const limiter = createLoginRateLimiter({ clock: () => now });
    for (let attempt = 0; attempt < 15; attempt += 1) {
      expect(
        limiter.consume({ ip: `192.0.2.${attempt + 1}`, identifier: 'Admin@Example.com' }).allowed,
      ).toBe(true);
    }
    const blocked = limiter.consume({ ip: '192.0.2.20', identifier: ' admin@example.com ' });
    expect(blocked).toMatchObject({ allowed: false, retryAfter: 900, dimension: 'identifier' });

    now += 15 * 60 * 1000;
    expect(limiter.consume({ ip: '192.0.2.20', identifier: 'admin@example.com' }).allowed).toBe(
      true,
    );
  });

  it('allows 30 attempts per shared IP across accounts, blocks the 31st, and expires the window', () => {
    let now = 0;
    const limiter = createLoginRateLimiter({ clock: () => now });
    for (let attempt = 0; attempt < 30; attempt += 1) {
      expect(
        limiter.consume({ ip: '198.51.100.4', identifier: `user${attempt}@example.com` }).allowed,
      ).toBe(true);
    }
    expect(limiter.consume({ ip: '198.51.100.4', identifier: 'other@example.com' })).toMatchObject({
      allowed: false,
      retryAfter: 900,
      dimension: 'ip',
    });
    now = 15 * 60 * 1000;
    expect(limiter.consume({ ip: '198.51.100.4', identifier: 'other@example.com' }).allowed).toBe(
      true,
    );
  });

  it('clears only the successful account limit so success does not permanently lock an account', () => {
    const limiter = createLoginRateLimiter({ clock: () => 1000 });
    for (let attempt = 0; attempt < 15; attempt += 1) {
      expect(
        limiter.consume({ ip: `203.0.113.${attempt + 1}`, identifier: 'rep@example.com' }).allowed,
      ).toBe(true);
    }
    expect(limiter.consume({ ip: '203.0.113.20', identifier: 'REP@example.com' }).allowed).toBe(
      false,
    );

    limiter.clearIdentifier(' rep@example.com ');
    expect(limiter.consume({ ip: '203.0.113.20', identifier: 'rep@example.com' }).allowed).toBe(
      true,
    );
  });
});
