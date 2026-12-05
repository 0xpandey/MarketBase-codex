import {
  AuthenticationFailedError,
  SessionRefreshFailedError,
} from '../domain/authenticationErrors.js';
import { normalizeEmail } from '../domain/roles.js';

const IDLE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const ABSOLUTE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

function timestamp(clock) {
  return new Date(clock());
}

function canAuthenticate(user) {
  return Boolean(
    user && user.status === 'active' && user.role !== 'Admin' && user.mfa?.status === 'notEnabled',
  );
}

export function createAuthenticationService({
  users,
  sessions,
  passwords,
  credentials,
  accessTokens,
  securityEvents,
  clock = () => Date.now(),
}) {
  if (!users || !sessions || !passwords || !credentials || !accessTokens || !securityEvents) {
    throw new TypeError('Identity authentication dependencies are required.');
  }

  async function issueAccessToken(user, session) {
    return accessTokens.issue({
      userId: user._id ?? user.id,
      sessionId: session.id,
      role: user.role,
    });
  }

  async function failedRefresh(tokenHash, now, reason = 'refresh.failed') {
    const revoked = tokenHash ? await sessions.revokeUsedTokenHash(tokenHash, now) : 0;
    if (revoked) {
      await securityEvents.record({ type: 'refresh.reuse_detected' });
    } else {
      await securityEvents.record({ type: reason });
    }
    throw new SessionRefreshFailedError();
  }

  return Object.freeze({
    async login({ email, password }) {
      const normalizedEmail = normalizeEmail(email);
      const user = normalizedEmail
        ? await users.findByEmailForAuthentication(normalizedEmail)
        : null;
      const validPassword = await passwords.verify(password, user?.passwordHash);

      if (!validPassword || !canAuthenticate(user)) {
        await securityEvents.record({
          type: 'login.failed',
          identifier: normalizedEmail,
        });
        throw new AuthenticationFailedError();
      }

      const now = timestamp(clock);
      const refresh = credentials.createRefreshToken();
      const absoluteExpiresAt = new Date(now.getTime() + ABSOLUTE_LIFETIME_MS);
      const session = await sessions.create({
        userId: user._id ?? user.id,
        tokenFamilyId: credentials.createTokenFamilyId(),
        currentTokenHash: refresh.hash,
        lastActivityAt: now,
        idleExpiresAt: new Date(
          Math.min(now.getTime() + IDLE_LIFETIME_MS, absoluteExpiresAt.getTime()),
        ),
        absoluteExpiresAt,
        revokedAt: null,
      });

      try {
        const accessToken = await issueAccessToken(user, session);
        const csrfToken = credentials.createCsrfToken();
        await securityEvents.record({
          type: 'login.succeeded',
          identifier: normalizedEmail,
          sessionId: session.id,
        });
        return Object.freeze({
          accessToken,
          refreshToken: refresh.token,
          csrfToken,
          user: Object.freeze({
            id: String(user._id ?? user.id),
            email: user.email,
            role: user.role,
          }),
        });
      } catch (error) {
        await sessions.revokeSession(session.id, 'security', timestamp(clock));
        throw error;
      }
    },

    async refresh(refreshToken) {
      const now = timestamp(clock);
      const tokenHash = credentials.hashRefreshToken(refreshToken);
      if (!tokenHash) return failedRefresh(null, now);
      const nextRefresh = credentials.createRefreshToken();
      const session = await sessions.rotate({
        tokenHash,
        nextTokenHash: nextRefresh.hash,
        now,
        nextIdleExpiresAt: new Date(now.getTime() + IDLE_LIFETIME_MS),
      });
      if (!session) return failedRefresh(tokenHash, now);

      const user = await users.findById(session.userId);
      if (!canAuthenticate(user)) {
        await sessions.revokeSession(session.id, 'security', now);
        await securityEvents.record({ type: 'refresh.account_unavailable', sessionId: session.id });
        throw new SessionRefreshFailedError();
      }

      try {
        const accessToken = await issueAccessToken(user, session);
        const csrfToken = credentials.createCsrfToken();
        await securityEvents.record({ type: 'refresh.succeeded', sessionId: session.id });
        return Object.freeze({ accessToken, refreshToken: nextRefresh.token, csrfToken });
      } catch (error) {
        await sessions.revokeSession(session.id, 'security', now);
        throw error;
      }
    },

    async logout(refreshToken) {
      const now = timestamp(clock);
      const tokenHash = credentials.hashRefreshToken(refreshToken);
      if (tokenHash) {
        const session = await sessions.revokeCurrentToken(tokenHash, now);
        if (session) {
          await securityEvents.record({
            type: 'session.revoked',
            sessionId: session.id,
            reason: 'logout',
          });
        } else {
          const revoked = await sessions.revokeUsedTokenHash(tokenHash, now);
          if (revoked) {
            await securityEvents.record({ type: 'refresh.reuse_detected' });
          } else {
            await securityEvents.record({ type: 'logout.completed' });
          }
        }
      } else {
        await securityEvents.record({ type: 'logout.completed' });
      }
    },

    async authenticateAccessToken(token) {
      const identity = await accessTokens.verify(token);
      const now = timestamp(clock);
      const active = await sessions.isActive(identity.sessionId, identity.userId, now);
      if (!active) throw new AuthenticationFailedError();
      const user = await users.findById(identity.userId);
      if (!canAuthenticate(user) || user.role !== identity.role)
        throw new AuthenticationFailedError();
      return Object.freeze(identity);
    },
  });
}
