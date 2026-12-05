import { Session } from './session.model.js';

function safeSession(session) {
  if (!session) return null;
  return {
    id: String(session._id),
    userId: String(session.userId),
    tokenFamilyId: session.tokenFamilyId,
    lastActivityAt: session.lastActivityAt,
    idleExpiresAt: session.idleExpiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    revokedAt: session.revokedAt,
  };
}

export function createSessionRepository(model = Session) {
  return Object.freeze({
    async create(session) {
      const created = await model.create(session);
      return safeSession(created);
    },

    async rotate({ tokenHash, nextTokenHash, now, nextIdleExpiresAt }) {
      const rotated = await model
        .findOneAndUpdate(
          {
            currentTokenHash: tokenHash,
            revokedAt: null,
            idleExpiresAt: { $gt: now },
            absoluteExpiresAt: { $gt: now },
          },
          {
            $set: {
              currentTokenHash: nextTokenHash,
              lastActivityAt: now,
              idleExpiresAt: nextIdleExpiresAt,
            },
            $addToSet: { usedTokenHashes: tokenHash },
          },
          { returnDocument: 'after', runValidators: true },
        )
        .select('+tokenFamilyId')
        .lean();
      return safeSession(rotated);
    },

    async revokeSession(sessionId, reason, now) {
      const result = await model.updateOne(
        { _id: sessionId, revokedAt: null },
        { $set: { revokedAt: now, revocationReason: reason } },
      );
      return result.modifiedCount;
    },

    async revokeAllForUser(userId, reason, now, session) {
      const result = await model.updateMany(
        { userId, revokedAt: null },
        { $set: { revokedAt: now, revocationReason: reason } },
        session ? { session } : undefined,
      );
      return result.modifiedCount;
    },

    async revokeUsedTokenHash(tokenHash, now) {
      const result = await model.updateOne(
        { usedTokenHashes: tokenHash, revokedAt: null },
        { $set: { revokedAt: now, revocationReason: 'refresh-reuse' } },
      );
      return result.modifiedCount;
    },

    async revokeCurrentToken(tokenHash, now) {
      const session = await model
        .findOneAndUpdate(
          { currentTokenHash: tokenHash, revokedAt: null },
          { $set: { revokedAt: now, revocationReason: 'logout' } },
          { returnDocument: 'after' },
        )
        .lean();
      return safeSession(session);
    },

    async isActive(sessionId, userId, now) {
      return Boolean(
        await model.exists({
          _id: sessionId,
          userId,
          revokedAt: null,
          idleExpiresAt: { $gt: now },
          absoluteExpiresAt: { $gt: now },
        }),
      );
    },
  });
}

export const sessionRepository = createSessionRepository();
