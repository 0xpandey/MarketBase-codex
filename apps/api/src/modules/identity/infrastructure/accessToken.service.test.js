import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { ACCESS_TOKEN_LIFETIME_SECONDS, createAccessTokenService } from './accessToken.service.js';

const secret = 'test-access-token-secret-at-least-32-bytes';
const identity = {
  userId: '65f000000000000000000001',
  sessionId: '65f000000000000000000002',
  role: 'Sales Representative',
};

describe('access token service', () => {
  it('issues a signed ten-minute token with required claims', async () => {
    const tokens = createAccessTokenService({
      secret,
      issuer: 'marketpulse-api',
      audience: 'marketpulse-web',
    });
    const token = await tokens.issue(identity);
    expect(await tokens.verify(token)).toEqual(identity);
    expect(token.split('.')).toHaveLength(3);
    expect(ACCESS_TOKEN_LIFETIME_SECONDS).toBe(600);
  });

  it('rejects expired, malformed, and incorrectly signed tokens', async () => {
    let now = new Date('2026-01-01T00:00:00.000Z');
    const issuer = createAccessTokenService({
      secret,
      issuer: 'issuer',
      audience: 'audience',
      clock: () => now,
    });
    const token = await issuer.issue(identity);
    now = new Date(now.getTime() + 601_000);
    await expect(issuer.verify(token)).rejects.toThrow(/invalid or expired/u);
    await expect(issuer.verify('not-a-jwt')).rejects.toThrow(/invalid or expired/u);

    const valid = await createAccessTokenService({
      secret,
      issuer: 'issuer',
      audience: 'audience',
    }).issue(identity);
    const other = createAccessTokenService({
      secret: `${secret}!`,
      issuer: 'issuer',
      audience: 'audience',
    });
    await expect(other.verify(valid)).rejects.toThrow(/invalid or expired/u);
  });

  it('rejects unexpected algorithms, wrong issuer/audience, and missing claims', async () => {
    const now = Math.floor(Date.now() / 1000);
    const key = new TextEncoder().encode(secret);
    const makeToken = (
      claims,
      alg = 'HS256',
      issuer = 'marketpulse-api',
      audience = 'marketpulse-web',
    ) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg, typ: 'JWT' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(identity.userId)
        .setJti('test-jti')
        .setIssuedAt(now)
        .setExpirationTime(now + 600)
        .sign(key);
    const verifier = createAccessTokenService({
      secret,
      issuer: 'marketpulse-api',
      audience: 'marketpulse-web',
    });

    await expect(
      verifier.verify(
        await makeToken(
          { sid: identity.sessionId, role: identity.role, token_use: 'access' },
          'HS384',
        ),
      ),
    ).rejects.toThrow(/invalid or expired/u);
    await expect(
      verifier.verify(
        await makeToken(
          { sid: identity.sessionId, role: identity.role, token_use: 'access' },
          'HS256',
          'other',
        ),
      ),
    ).rejects.toThrow(/invalid or expired/u);
    await expect(
      verifier.verify(
        await makeToken(
          { sid: identity.sessionId, role: identity.role, token_use: 'access' },
          'HS256',
          'marketpulse-api',
          'other',
        ),
      ),
    ).rejects.toThrow(/invalid or expired/u);
    await expect(
      verifier.verify(await makeToken({ role: identity.role, token_use: 'access' })),
    ).rejects.toThrow(/invalid or expired/u);
  });

  it('rejects unapproved roles and invalid identity claims', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sid: 'bad', role: 'Owner', token_use: 'access' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer('marketpulse-api')
      .setAudience('marketpulse-web')
      .setSubject(identity.userId)
      .setJti('test-jti')
      .setIssuedAt(now)
      .setExpirationTime(now + 600)
      .sign(new TextEncoder().encode(secret));
    const verifier = createAccessTokenService({
      secret,
      issuer: 'marketpulse-api',
      audience: 'marketpulse-web',
    });
    await expect(verifier.verify(token)).rejects.toThrow(/invalid or expired/u);
  });

  it('rejects unsigned tokens', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: identity.userId, sid: identity.sessionId }),
    ).toString('base64url');
    const verifier = createAccessTokenService({
      secret,
      issuer: 'marketpulse-api',
      audience: 'marketpulse-web',
    });
    await expect(verifier.verify(`${header}.${payload}.`)).rejects.toThrow(/invalid or expired/u);
  });
});
