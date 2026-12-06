import { MfaChallenge } from './mfaChallenge.model.js';

function safeChallenge(challenge) {
  if (!challenge) return null;
  return {
    id: String(challenge._id),
    userId: String(challenge.userId),
    purpose: challenge.purpose,
    createdAt: challenge.createdAt,
    expiresAt: challenge.expiresAt,
    consumedAt: challenge.consumedAt,
    revokedAt: challenge.revokedAt,
  };
}

export function createMfaChallengeRepository(model = MfaChallenge) {
  return Object.freeze({
    async create(record, session) {
      const [created] = await model.create([record], session ? { session } : {});
      return safeChallenge(created);
    },
    async findByHash(challengeHash) {
      return safeChallenge(await model.findOne({ challengeHash }).lean());
    },
    async consume(challengeHash, purpose, now, session) {
      const challenge = await model
        .findOneAndUpdate(
          {
            challengeHash,
            purpose,
            consumedAt: null,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          { $set: { consumedAt: now } },
          { returnDocument: 'after', runValidators: true, session },
        )
        .lean();
      return safeChallenge(challenge);
    },
    async revokePendingForUser(userId, purpose, now, session) {
      const result = await model.updateMany(
        { userId, purpose, consumedAt: null, revokedAt: null },
        { $set: { revokedAt: now } },
        session ? { session } : {},
      );
      return result.modifiedCount;
    },
  });
}

export const mfaChallengeRepository = createMfaChallengeRepository();
