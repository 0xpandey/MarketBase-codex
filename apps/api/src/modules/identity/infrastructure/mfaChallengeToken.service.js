import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

const CHALLENGE_TTL_SECONDS = 5 * 60;
const ALLOWED_PURPOSES = new Set(['mfaLogin', 'adminEnrollment', 'adminEnrollmentVerify']);

export class InvalidMfaChallengeError extends Error {
  constructor(reason = 'invalid') {
    super('The MFA challenge is invalid or expired.');
    this.name = 'InvalidMfaChallengeError';
    this.reason = reason;
  }
}

export function createMfaChallengeTokenService({
  secret,
  issuer,
  audience,
  repository,
  clock = () => Date.now(),
  ttlSeconds = CHALLENGE_TTL_SECONDS,
}) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new TypeError('JWT_ACCESS_SECRET must contain at least 32 UTF-8 bytes.');
  }
  if (!repository || !issuer || !audience || !Number.isInteger(ttlSeconds) || ttlSeconds < 60) {
    throw new TypeError('MFA challenge configuration is invalid.');
  }
  const key = new TextEncoder().encode(secret);

  return Object.freeze({
    async issue({ userId, purpose, session }) {
      if (!ALLOWED_PURPOSES.has(purpose)) throw new TypeError('MFA challenge purpose is invalid.');
      const now = new Date(clock());
      const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
      const jti = randomBytes(32).toString('base64url');
      const token = await new SignJWT({ purpose, token_use: 'mfa_challenge' })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(String(userId))
        .setJti(jti)
        .setIssuedAt(Math.floor(now.getTime() / 1000))
        .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
        .sign(key);
      const challengeHash = createHash('sha256').update(jti).digest('hex');
      await repository.create(
        { challengeHash, userId, purpose, createdAt: now, expiresAt },
        session,
      );
      return Object.freeze({ token, expiresAt });
    },

    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ['HS256'],
          issuer,
          audience,
          currentDate: new Date(clock()),
        });
        if (
          payload.token_use !== 'mfa_challenge' ||
          !ALLOWED_PURPOSES.has(payload.purpose) ||
          typeof payload.sub !== 'string' ||
          !/^[a-f\d]{24}$/iu.test(payload.sub) ||
          typeof payload.jti !== 'string' ||
          !/^[A-Za-z0-9_-]{43}$/u.test(payload.jti)
        ) {
          throw new InvalidMfaChallengeError();
        }
        return Object.freeze({
          userId: payload.sub,
          purpose: payload.purpose,
          challengeHash: createHash('sha256').update(payload.jti).digest('hex'),
        });
      } catch (error) {
        if (error instanceof InvalidMfaChallengeError) throw error;
        const reason = error?.code === 'ERR_JWT_EXPIRED' ? 'expired' : 'invalid';
        throw new InvalidMfaChallengeError(reason);
      }
    },
  });
}
