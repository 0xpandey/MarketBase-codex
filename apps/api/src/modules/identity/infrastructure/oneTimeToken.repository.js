import { OneTimeToken } from './oneTimeToken.model.js';

function withSession(query, session) {
  return session ? query.session(session) : query;
}

function safeRecord(record) {
  if (!record) return null;
  return {
    id: String(record._id),
    userId: String(record.userId),
    createdBy: String(record.createdBy),
    purpose: record.purpose,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    state: record.state,
    consumedAt: record.consumedAt,
    revokedAt: record.revokedAt,
  };
}

export function createOneTimeTokenRepository(model = OneTimeToken) {
  return Object.freeze({
    async create(record, session) {
      const [created] = await model.create([record], session ? { session } : undefined);
      return safeRecord(created);
    },

    async findByHash(tokenHash) {
      const record = await model.findOne({ tokenHash }).select('+tokenHash').lean();
      return safeRecord(record);
    },

    async findPendingForUser(userId, purpose, now, session) {
      const record = await withSession(
        model.findOne({
          userId,
          purpose,
          state: 'pending',
          consumedAt: null,
          revokedAt: null,
          expiresAt: { $gt: now },
        }),
        session,
      ).lean();
      return safeRecord(record);
    },

    async findLatestForUser(userId, purpose, session) {
      const record = await withSession(
        model.findOne({ userId, purpose }).sort({ createdAt: -1 }),
        session,
      ).lean();
      return safeRecord(record);
    },

    async revokePendingForUser(userId, purpose, now, session) {
      const result = await model.updateMany(
        { userId, purpose, state: 'pending' },
        { $set: { state: 'revoked', revokedAt: now, revocationReason: 'replaced' } },
        session ? { session } : undefined,
      );
      return result.modifiedCount;
    },

    async consume(tokenHash, purpose, now, session) {
      const record = await model
        .findOneAndUpdate(
          {
            tokenHash,
            purpose,
            state: 'pending',
            consumedAt: null,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          { $set: { state: 'consumed', consumedAt: now } },
          { returnDocument: 'after', runValidators: true, session },
        )
        .lean();
      return safeRecord(record);
    },
  });
}

export const oneTimeTokenRepository = createOneTimeTokenRepository();
