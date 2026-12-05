import { jwtVerify, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { USER_ROLES } from '../domain/roles.js';

export const ACCESS_TOKEN_LIFETIME_SECONDS = 10 * 60;

export class InvalidAccessTokenError extends Error {
  constructor() {
    super('The access token is invalid or expired.');
    this.name = 'InvalidAccessTokenError';
  }
}

export function createAccessTokenService({ secret, issuer, audience, clock = () => new Date() }) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new TypeError('JWT_ACCESS_SECRET must contain at least 32 UTF-8 bytes.');
  }
  if (typeof issuer !== 'string' || !issuer || typeof audience !== 'string' || !audience) {
    throw new TypeError('JWT issuer and audience must be configured.');
  }
  const key = new TextEncoder().encode(secret);

  return Object.freeze({
    async issue({ userId, sessionId, role }) {
      const now = Math.floor(clock().getTime() / 1000);
      return new SignJWT({ sid: String(sessionId), role, token_use: 'access' })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(String(userId))
        .setJti(randomUUID())
        .setIssuedAt(now)
        .setExpirationTime(now + ACCESS_TOKEN_LIFETIME_SECONDS)
        .sign(key);
    },

    async verify(token) {
      if (typeof token !== 'string' || token.length > 8192) throw new InvalidAccessTokenError();
      try {
        const { payload, protectedHeader } = await jwtVerify(token, key, {
          algorithms: ['HS256'],
          issuer,
          audience,
          currentDate: clock(),
          requiredClaims: ['exp', 'iat', 'iss', 'aud', 'sub', 'jti', 'sid', 'role', 'token_use'],
        });
        if (
          protectedHeader.alg !== 'HS256' ||
          protectedHeader.typ !== 'JWT' ||
          typeof payload.sub !== 'string' ||
          !/^[a-f\d]{24}$/iu.test(payload.sub) ||
          typeof payload.sid !== 'string' ||
          !/^[a-f\d]{24}$/iu.test(payload.sid) ||
          !USER_ROLES.includes(payload.role) ||
          payload.token_use !== 'access' ||
          typeof payload.jti !== 'string' ||
          !payload.jti ||
          typeof payload.iat !== 'number' ||
          typeof payload.exp !== 'number' ||
          payload.iat > Math.floor(clock().getTime() / 1000) ||
          payload.exp <= payload.iat ||
          payload.exp - payload.iat > ACCESS_TOKEN_LIFETIME_SECONDS
        ) {
          throw new InvalidAccessTokenError();
        }
        return Object.freeze({ userId: payload.sub, sessionId: payload.sid, role: payload.role });
      } catch {
        throw new InvalidAccessTokenError();
      }
    },
  });
}
